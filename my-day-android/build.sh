#!/bin/bash
# aapt2 + javac + dx + apksigner. No Android Studio needed.
set -e
cd "$(dirname "$0")"; F=$(ls lib/android-all-13*.jar); rm -rf out/classes out/gen out/dex; mkdir -p out/classes out/dex
python3 - <<'P'
import os;os.chdir('app');exec(open('gen.py').read())
P
aapt2 compile --dir app/res -o out/res.zip
aapt2 link -I "$F" --manifest app/AndroidManifest.xml --java out/gen -o out/base.apk out/res.zip
javac -nowarn --release 8 -cp "$F" -d out/classes $(find app/java out/gen -name "*.java") 2> out/javac.log || { grep -A3 error out/javac.log | head -40; exit 1; }
java -cp lib/dx.jar com.android.dx.command.Main --dex --min-sdk-version=26 --output=out/dex/classes.dex out/classes 2> out/dx.log || { head -30 out/dx.log; exit 1; }
cp out/base.apk out/u.apk; (cd out/dex && zip -q -j ../u.apk classes.dex); zipalign -f 4 out/u.apk out/al.apk
[ -f key/my-day.jks ] || { [ -f key/pass ] || { echo "Put a password of your own in key/pass first"; exit 1; }; mkdir -p key; keytool -genkeypair -keystore key/my-day.jks -storepass:file key/pass -keypass:file key/pass -alias myday -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=My day" 2>/dev/null; }
apksigner sign --ks key/my-day.jks --ks-pass file:key/pass --min-sdk-version 26 --out out/my-day.apk out/al.apk
apksigner verify --verbose out/my-day.apk 2>&1 | grep -E "Verif"; ls -la out/my-day.apk
