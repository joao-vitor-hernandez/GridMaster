# Keep kotlinx.serialization generated serializers
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.gridmaster.app.**$$serializer { *; }
-keepclassmembers class com.gridmaster.app.** {
    *** Companion;
}
-keepclasseswithmembers class com.gridmaster.app.** {
    kotlinx.serialization.KSerializer serializer(...);
}
