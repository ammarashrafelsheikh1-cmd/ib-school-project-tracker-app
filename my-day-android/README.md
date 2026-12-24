# My day for Android

Five home screen widgets (today's list, study timer, progress, week ahead, countdown) and an app for tasks, study time and the study plan. It needs no internet and saves everything on the device.

`build.sh` needs `aapt2`, `apksigner` and `zipalign` (Ubuntu packages), a JDK, and two files from Maven Central in `lib/`: `android-all-13-robolectric-9030017.jar` (org.robolectric:android-all) and `dx.jar` (com.jakewharton.android.repackaged:dalvik-dx 16.0.1). The signing key and its password stay in `key/`, which git ignores.
