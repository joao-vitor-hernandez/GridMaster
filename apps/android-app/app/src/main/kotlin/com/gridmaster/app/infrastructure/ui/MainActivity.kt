package com.gridmaster.app.infrastructure.ui

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.gridmaster.app.BuildConfig
import com.gridmaster.app.application.CadenceProfileName
import com.gridmaster.app.infrastructure.capture.ScreenCaptureForegroundService
import com.gridmaster.app.infrastructure.flavor.FlavorServices
import com.gridmaster.app.infrastructure.prefs.AssistantPreferences
import com.gridmaster.app.infrastructure.prefs.ExecutionMode

private val GridLightColors = lightColorScheme(
    primary = Color(0xFF0A66C2),
    onPrimary = Color.White,
    secondary = Color(0xFF059669),
    background = Color(0xFFF8FAFC),
    surface = Color.White,
    onBackground = Color(0xFF0F172A),
    onSurface = Color(0xFF0F172A),
    surfaceVariant = Color(0xFFE2E8F0),
)

private val GridDarkColors = darkColorScheme(
    primary = Color(0xFF38BDF8),
    onPrimary = Color(0xFF082F49),
    secondary = Color(0xFF34D399),
    background = Color(0xFF0B1120),
    surface = Color(0xFF1E293B),
    onBackground = Color(0xFFF8FAFC),
    onSurface = Color(0xFFF8FAFC),
    surfaceVariant = Color(0xFF334155),
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val colors = if (isSystemInDarkTheme()) GridDarkColors else GridLightColors
            MaterialTheme(colorScheme = colors) {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background,
                ) {
                    GridMasterOnboardingScreen()
                }
            }
        }
    }
}

@Composable
private fun GridMasterOnboardingScreen() {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    var hasOverlay by remember { mutableStateOf(Settings.canDrawOverlays(context)) }
    val isServiceActive by ScreenCaptureForegroundService.isRunningFlow.collectAsState()
    var isAccessibilityReady by remember { mutableStateOf(FlavorServices.isAutoExecuteReady(context)) }
    var selectedMode by remember { mutableStateOf(AssistantPreferences.getExecutionMode(context)) }
    var selectedCadence by remember { mutableStateOf(AssistantPreferences.getCadence(context)) }

    fun refreshState() {
        hasOverlay = Settings.canDrawOverlays(context)
        isAccessibilityReady = FlavorServices.isAutoExecuteReady(context)
    }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                refreshState()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val mediaProjectionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val serviceIntent = Intent(context, ScreenCaptureForegroundService::class.java).apply {
                putExtra(ScreenCaptureForegroundService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(ScreenCaptureForegroundService.EXTRA_RESULT_DATA, result.data)
            }
            ContextCompat.startForegroundService(context, serviceIntent)
        }
    }

    val notificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) {
        refreshState()
        val mgr = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        mediaProjectionLauncher.launch(mgr.createScreenCaptureIntent())
    }

    fun launchProjectionOrNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                return
            }
        }
        val mgr = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        mediaProjectionLauncher.launch(mgr.createScreenCaptureIntent())
    }

    val totalSteps = if (FlavorServices.isAutoExecuteSupported) 3 else 2
    val completedSteps = listOfNotNull(
        hasOverlay,
        isServiceActive,
        if (FlavorServices.isAutoExecuteSupported) isAccessibilityReady else null,
    ).count { it }

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .safeDrawingPadding(),
        bottomBar = {
            // Single high-contrast CTA in Thumb Zone (Fitts + Von Restorff)
            Surface(
                tonalElevation = 4.dp,
                color = MaterialTheme.colorScheme.background,
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp, vertical = 14.dp),
                ) {
                    val ctaText = when {
                        !hasOverlay -> "1. Permitir Sobreposição"
                        !isServiceActive -> "Ativar Botão Flutuante"
                        else -> "Desativar Botão Flutuante"
                    }
                    Button(
                        onClick = {
                            when {
                                !hasOverlay -> {
                                    val intent = Intent(
                                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                        Uri.parse("package:${context.packageName}"),
                                    )
                                    context.startActivity(intent)
                                }
                                !isServiceActive -> launchProjectionOrNotifications()
                                else -> {
                                    val stopIntent = Intent(
                                        context,
                                        ScreenCaptureForegroundService::class.java,
                                    ).apply {
                                        action = ScreenCaptureForegroundService.ACTION_STOP
                                    }
                                    context.startService(stopIntent)
                                }
                            }
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(54.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = if (isServiceActive) {
                            ButtonDefaults.buttonColors(
                                containerColor = MaterialTheme.colorScheme.surfaceVariant,
                                contentColor = MaterialTheme.colorScheme.onSurface,
                            )
                        } else {
                            ButtonDefaults.buttonColors()
                        },
                    ) {
                        Text(
                            text = ctaText,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
        },
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            // Header
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = "GridMaster",
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.Bold,
                )
                val subtitle = if (BuildConfig.ALLOW_AUTO_EXECUTE) {
                    "Edição Personal Dev • Guia Visual 50% + Auto-Toque"
                } else {
                    "Assistente Visual para Puzzles Diários"
                }
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.72f),
                )
            }

            // Card 1: Setup Progress (Zeigarnik Effect + Goal Gradient)
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.surfaceVariant),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "Configuração Rápida",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = "$completedSteps/$totalSteps prontos",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.Bold,
                        )
                    }

                    LinearProgressIndicator(
                        progress = { completedSteps.toFloat() / totalSteps.toFloat() },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(8.dp)
                            .clip(RoundedCornerShape(4.dp)),
                    )

                    PermissionStepRow(
                        title = "1. Sobrepor a outros apps",
                        subtitle = "Exibe o botão flutuante e o gabarito transparente.",
                        done = hasOverlay,
                    )
                    PermissionStepRow(
                        title = "2. Captura sob demanda (MediaProjection)",
                        subtitle = "Lê o tabuleiro atual apenas ao tocar em Resolver.",
                        done = isServiceActive,
                    )
                    if (FlavorServices.isAutoExecuteSupported) {
                        PermissionStepRow(
                            title = "3. Acessibilidade (Auto-Resolver)",
                            subtitle = "Opcional: executa toques e arrastos humanizados.",
                            done = isAccessibilityReady,
                        )
                        if (!isAccessibilityReady) {
                            OutlinedButton(
                                onClick = { FlavorServices.openAutoExecuteSettings(context) },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(48.dp),
                                shape = RoundedCornerShape(12.dp),
                            ) {
                                Text("Abrir Configurações de Acessibilidade")
                            }
                        }
                    }
                }
            }

            // Card 2: Execution Mode & Cadence (Hick's & Miller's Laws)
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.surfaceVariant),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        text = "Modo de Assistência",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        SelectableChipButton(
                            label = "Guia Visual 50%",
                            selected = selectedMode == ExecutionMode.VISUAL_GUIDE,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                selectedMode = ExecutionMode.VISUAL_GUIDE
                                AssistantPreferences.setExecutionMode(context, ExecutionMode.VISUAL_GUIDE)
                            },
                        )
                        if (FlavorServices.isAutoExecuteSupported) {
                            SelectableChipButton(
                                label = "Auto-Resolver",
                                selected = selectedMode == ExecutionMode.AUTO_EXECUTE,
                                modifier = Modifier.weight(1f),
                                onClick = {
                                    selectedMode = ExecutionMode.AUTO_EXECUTE
                                    AssistantPreferences.setExecutionMode(context, ExecutionMode.AUTO_EXECUTE)
                                },
                            )
                        }
                    }

                    if (FlavorServices.isAutoExecuteSupported && selectedMode == ExecutionMode.AUTO_EXECUTE) {
                        Text(
                            text = "Cadência Humanizada",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.78f),
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            SelectableChipButton(
                                label = "Rápido",
                                selected = selectedCadence == CadenceProfileName.FAST_HUMAN,
                                modifier = Modifier.weight(1f),
                                onClick = {
                                    selectedCadence = CadenceProfileName.FAST_HUMAN
                                    AssistantPreferences.setCadence(context, CadenceProfileName.FAST_HUMAN)
                                },
                            )
                            SelectableChipButton(
                                label = "Natural",
                                selected = selectedCadence == CadenceProfileName.NATURAL,
                                modifier = Modifier.weight(1f),
                                onClick = {
                                    selectedCadence = CadenceProfileName.NATURAL
                                    AssistantPreferences.setCadence(context, CadenceProfileName.NATURAL)
                                },
                            )
                        }
                    }
                }
            }

            // Card 3: Privacy & Supported Games (Miller's Chunking)
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.surfaceVariant),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = "Privacidade 100% On-Device",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = "Nenhuma imagem da tela é gravada em disco ou enviada para a nuvem. Suporta Queens, Tango, Zip, Mini Sudoku, Sumbreak e Patches.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.75f),
                    )
                }
            }

            Spacer(modifier = Modifier.height(8.dp))
        }
    }
}

@Composable
private fun PermissionStepRow(
    title: String,
    subtitle: String,
    done: Boolean,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.68f),
            )
        }
        Text(
            text = if (done) "OK" else "Pendente",
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Bold,
            color = if (done) {
                MaterialTheme.colorScheme.secondary
            } else {
                MaterialTheme.colorScheme.onSurface.copy(alpha = 0.5f)
            },
            modifier = Modifier.padding(start = 12.dp),
        )
    }
}

@Composable
private fun SelectableChipButton(
    label: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    OutlinedButton(
        onClick = onClick,
        modifier = modifier.height(48.dp),
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(
            width = if (selected) 2.dp else 1.dp,
            color = if (selected) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.surfaceVariant
            },
        ),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = if (selected) {
                MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)
            } else {
                Color.Transparent
            },
        ),
    ) {
        Text(
            text = label,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = if (selected) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.onSurface
            },
        )
    }
}
