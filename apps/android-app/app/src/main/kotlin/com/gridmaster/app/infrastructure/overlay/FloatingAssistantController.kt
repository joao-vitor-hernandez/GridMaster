package com.gridmaster.app.infrastructure.overlay

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.LinearLayout
import android.widget.TextView
import com.gridmaster.app.adapters.overlay.FloatingOverlayPresenterAdapter
import com.gridmaster.app.adapters.vision.PixelBuffer
import com.gridmaster.app.adapters.vision.VisionBoardExtractorAdapter
import com.gridmaster.app.application.ExtractedScreenBoard
import com.gridmaster.app.application.HumanCadenceScheduler
import com.gridmaster.app.application.SolvePuzzleUseCase
import com.gridmaster.app.domain.model.PuzzleType
import com.gridmaster.app.infrastructure.flavor.FlavorServices
import com.gridmaster.app.infrastructure.prefs.AssistantPreferences
import com.gridmaster.app.infrastructure.prefs.ExecutionMode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.abs

/**
 * Manages the WindowManager Floating Pill (Thumb Zone, >= 48dp, magnetic edge snap)
 * and coordinates on-demand screen capture -> vision -> solver -> overlay / auto-execute.
 */
class FloatingAssistantController(
    private val context: Context,
    private val frameProvider: () -> PixelBuffer?,
) {
    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val visionExtractor = VisionBoardExtractorAdapter(frameProvider = { frameProvider() })
    private val solveUseCase = SolvePuzzleUseCase()
    private val cadenceScheduler = HumanCadenceScheduler()
    private val overlayPresenter = FloatingOverlayPresenterAdapter(context, windowManager)

    private var pillContainer: LinearLayout? = null
    private var primaryButton: TextView? = null
    private var secondaryButton: TextView? = null
    private var pillParams: WindowManager.LayoutParams? = null
    private var activeJob: Job? = null
    private var hasActiveGuide: Boolean = false
    private var activePuzzleType: PuzzleType? = null

    fun showFloatingPill() {
        if (pillContainer != null) return

        val metrics = context.resources.displayMetrics
        val density = metrics.density
        val minTouchPx = (52 * density).toInt() // >= 48dp per Fitts's Law
        val hPad = (16 * density).toInt()

        val bg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = 28 * density
            setColor(Color.argb(238, 15, 23, 42))
            setStroke((1.5f * density).toInt(), Color.argb(180, 56, 189, 248))
        }

        val container = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = bg
            elevation = 10 * density
            minimumHeight = minTouchPx
        }

        val primary = TextView(context).apply {
            text = "Resolver"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            minHeight = minTouchPx
            minWidth = (96 * density).toInt()
            setPadding(hPad, 0, hPad, 0)
        }

        val secondary = TextView(context).apply {
            text = "✕"
            setTextColor(Color.argb(220, 248, 113, 113))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            minHeight = minTouchPx
            minWidth = minTouchPx
            visibility = View.GONE
            setOnClickListener { handleSecondaryClick() }
        }

        container.addView(primary)
        container.addView(secondary)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            // Initial Thumb Zone placement (bottom-right edge)
            x = metrics.widthPixels - (124 * density).toInt()
            y = (metrics.heightPixels * 0.72f).toInt()
        }

        attachDragAndTapHandler(primary, container, params, metrics.widthPixels)

        windowManager.addView(container, params)
        pillContainer = container
        primaryButton = primary
        secondaryButton = secondary
        pillParams = params
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun attachDragAndTapHandler(
        target: View,
        container: View,
        params: WindowManager.LayoutParams,
        screenWidth: Int,
    ) {
        val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
        var downRawX = 0f
        var downRawY = 0f
        var startX = 0
        var startY = 0
        var dragging = false

        target.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downRawX = event.rawX
                    downRawY = event.rawY
                    startX = params.x
                    startY = params.y
                    dragging = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downRawX
                    val dy = event.rawY - downRawY
                    if (!dragging && (abs(dx) > touchSlop || abs(dy) > touchSlop)) {
                        dragging = true
                    }
                    if (dragging) {
                        params.x = (startX + dx).toInt().coerceIn(0, maxOf(0, screenWidth - container.width))
                        params.y = (startY + dy).toInt().coerceAtLeast(0)
                        runCatching { windowManager.updateViewLayout(container, params) }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!dragging) {
                        handlePrimaryClick()
                    } else {
                        snapToNearestEdge(container, params, screenWidth)
                    }
                    true
                }
                else -> false
            }
        }
    }

    private fun snapToNearestEdge(
        container: View,
        params: WindowManager.LayoutParams,
        screenWidth: Int,
    ) {
        val margin = (10 * context.resources.displayMetrics.density).toInt()
        val mid = params.x + container.width / 2
        val targetX = if (mid < screenWidth / 2) {
            margin
        } else {
            (screenWidth - container.width - margin).coerceAtLeast(margin)
        }
        ValueAnimator.ofInt(params.x, targetX).apply {
            duration = 180L
            interpolator = DecelerateInterpolator()
            addUpdateListener { anim ->
                params.x = anim.animatedValue as Int
                runCatching { windowManager.updateViewLayout(container, params) }
            }
            start()
        }
    }

    private fun handlePrimaryClick() {
        if (activeJob?.isActive == true) {
            activeJob?.cancel()
            activeJob = null
            setPillState("Cancelado", showSecondary = hasActiveGuide)
            return
        }

        if (hasActiveGuide && activePuzzleType == PuzzleType.SUMBREAK) {
            scope.launch {
                val hasNext = overlayPresenter.advanceSumbreakStep()
                if (!hasNext) {
                    hasActiveGuide = false
                    activePuzzleType = null
                    setPillState("Resolver", showSecondary = false)
                }
            }
            return
        }

        activeJob = scope.launch {
            setPillState("Lendo...", showSecondary = false)
            val result = withContext(Dispatchers.Default) {
                runCatching {
                    val extracted = visionExtractor.extractActiveBoard()
                    val plan = solveUseCase.solveBoard(extracted.board)
                    extracted to plan
                }
            }

            result.onFailure { err ->
                android.util.Log.w("GridMaster", "Vision/Solve failed: ${err.message}", err)
                hasActiveGuide = false
                activePuzzleType = null
                val msg = err.message.orEmpty()
                val shortMsg = when {
                    msg.contains("Nenhum frame", ignoreCase = true) -> "Sem frame"
                    msg.contains("grade", ignoreCase = true) -> "Sem grade"
                    else -> "Erro leitura"
                }
                setPillState(shortMsg, showSecondary = false)
            }.onSuccess { (extracted, plan) ->
                activePuzzleType = plan.puzzleType
                val mode = AssistantPreferences.getExecutionMode(context)
                val autoReady = FlavorServices.isAutoExecuteReady(context)
                val canAuto = mode == ExecutionMode.AUTO_EXECUTE &&
                    FlavorServices.isAutoExecuteSupported &&
                    autoReady &&
                    plan.puzzleType != PuzzleType.MINI_SUDOKU

                android.util.Log.i("GridMaster", "Dispatching ${plan.puzzleType}: mode=$mode, autoReady=$autoReady, canAuto=$canAuto")

                if (canAuto) {
                    overlayPresenter.clearGuide()
                    hasActiveGuide = false
                    setPillState("Parar", showSecondary = false)
                    val schedule = cadenceScheduler.schedule(
                        plan.steps,
                        AssistantPreferences.getCadence(context),
                    )
                    runCatching {
                        FlavorServices.createExecutorPort().execute(extracted, plan, schedule)
                    }.onSuccess {
                        setPillState("${plan.puzzleType.displayLabel()} ✓", showSecondary = false)
                    }.onFailure { err ->
                        android.util.Log.w("GridMaster", "Auto-execute failed: ${err.message}", err)
                        presentVisualFallback(extracted, plan)
                    }
                } else {
                    if (mode == ExecutionMode.AUTO_EXECUTE &&
                        FlavorServices.isAutoExecuteSupported &&
                        !autoReady &&
                        plan.puzzleType != PuzzleType.MINI_SUDOKU
                    ) {
                        android.widget.Toast.makeText(
                            context,
                            "Acessibilidade desconectada — reative nas configurações para Auto-Resolver.",
                            android.widget.Toast.LENGTH_LONG,
                        ).show()
                    }
                    presentVisualFallback(extracted, plan)
                }
            }
        }
    }

    private suspend fun presentVisualFallback(
        extracted: ExtractedScreenBoard,
        plan: com.gridmaster.app.domain.model.SolutionPlan,
    ) {
        overlayPresenter.presentGuide(extracted, plan)
        hasActiveGuide = true
        val label = if (plan.puzzleType == PuzzleType.SUMBREAK) {
            "Próx. ➔"
        } else {
            "${plan.puzzleType.displayLabel()} ✓"
        }
        setPillState(label, showSecondary = true)
    }

    private fun handleSecondaryClick() {
        scope.launch {
            activeJob?.cancel()
            overlayPresenter.clearGuide()
            hasActiveGuide = false
            activePuzzleType = null
            setPillState("Resolver", showSecondary = false)
        }
    }

    private fun setPillState(label: String, showSecondary: Boolean) {
        primaryButton?.text = label
        secondaryButton?.visibility = if (showSecondary) View.VISIBLE else View.GONE
    }

    fun destroy() {
        activeJob?.cancel()
        scope.launch {
            overlayPresenter.clearGuide()
            pillContainer?.let { view ->
                runCatching { windowManager.removeView(view) }
            }
            pillContainer = null
            scope.cancel()
        }
    }
}

private fun PuzzleType.displayLabel(): String = when (this) {
    PuzzleType.QUEENS -> "Queens"
    PuzzleType.TANGO -> "Tango"
    PuzzleType.ZIP -> "Zip"
    PuzzleType.MINI_SUDOKU -> "Sudoku"
    PuzzleType.SUMBREAK -> "Sumbreak"
    PuzzleType.PATCHES -> "Patches"
}
