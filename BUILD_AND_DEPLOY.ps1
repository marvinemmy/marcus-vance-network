param(
    [switch]$SkipPrebuild,
    [switch]$SkipUpload
)

$ErrorActionPreference = "Stop"

# ── Secrets requis (jamais en dur dans le repo) ──────────────────────────────
# Définis-les avant de lancer le script, p.ex. :
#   $env:MVN_ADMIN_TOKEN = '...'; $env:MVN_RELEASE_KEYSTORE_PASSWORD = '...'
if (-not $env:MVN_ADMIN_TOKEN) { throw "MVN_ADMIN_TOKEN non defini (token upload admin)" }
if (-not $env:MVN_RELEASE_KEYSTORE_PASSWORD) { throw "MVN_RELEASE_KEYSTORE_PASSWORD non defini (mot de passe keystore release)" }

# ── Fermeture VS Code pour libérer RAM avant le build ────────────────────────
Write-Host "Fermeture VS Code pour liberer la RAM..." -ForegroundColor Yellow
Get-Process Code -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 3

$APP_DIR     = "C:\Users\User\marcus\app"
$ANDROID_DIR = "$APP_DIR\android"
$APK_OUT     = "$ANDROID_DIR\app\build\outputs\apk\release\app-release.apk"
$UPLOAD_URL  = "https://lnsgroup.dev/admin/apk/upload"
$DOWNLOAD    = "https://lnsgroup.dev/download/marcus-vance-latest.apk"
$ADMIN_TOKEN = $env:MVN_ADMIN_TOKEN

$env:EXPO_PUBLIC_API_URL           = "https://api.marcusvance.com"
$env:EXPO_PUBLIC_APP_URL           = "https://marcusvance.com"
$env:EXPO_PUBLIC_SUPABASE_URL      = "https://vymqilweddwdsqqoyqaq.supabase.co"
$env:EXPO_PUBLIC_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5bXFpbHdlZGR3ZHNxcW95cWFxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgwODg0OTAsImV4cCI6MjA5MzY2NDQ5MH0.3ksk68jBcs-ysvehVrxV0NwX__770xPKCQyjSrrLMZI"

Set-Location $APP_DIR

Write-Host ""
Write-Host "======================================" -ForegroundColor Cyan
Write-Host " Marcus Vance Network - Build & Deploy" -ForegroundColor Cyan
Write-Host "======================================" -ForegroundColor Cyan
Write-Host ""

$START = Get-Date

# ── 1. Expo Prebuild ──────────────────────────────────────────────────────────
if ($SkipPrebuild) {
    Write-Host "[1/4] Prebuild ignore (-SkipPrebuild)" -ForegroundColor Yellow
} else {
    Write-Host "[1/4] Expo prebuild Android..." -ForegroundColor Cyan
    & npx expo prebuild --platform android --no-install
    if ($LASTEXITCODE -ne 0) { throw "Prebuild echoue" }
    Write-Host "      OK" -ForegroundColor Green
}

# ── 2. Signing config (idempotent) ────────────────────────────────────────────
Write-Host "[2/4] Verification signing config..." -ForegroundColor Cyan
$GRADLE_PATH = "$ANDROID_DIR\app\build.gradle"
$GRADLE = Get-Content $GRADLE_PATH -Raw

if ($GRADLE -notmatch "storeFile file\('release.keystore'\)") {
    Write-Host "      Injection signing config..." -ForegroundColor Yellow
    $L = [System.Environment]::NewLine
    $SIG  = "    signingConfigs {" + $L
    $SIG += "        debug {" + $L
    $SIG += "            storeFile file('debug.keystore')" + $L
    $SIG += "            storePassword 'android'" + $L
    $SIG += "            keyAlias 'androiddebugkey'" + $L
    $SIG += "            keyPassword 'android'" + $L
    $SIG += "        }" + $L
    $SIG += "        release {" + $L
    $SIG += "            storeFile file('release.keystore')" + $L
    $SIG += "            storePassword '$($env:MVN_RELEASE_KEYSTORE_PASSWORD)'" + $L
    $SIG += "            keyAlias 'marcus-vance-key'" + $L
    $SIG += "            keyPassword '$($env:MVN_RELEASE_KEYSTORE_PASSWORD)'" + $L
    $SIG += "        }" + $L
    $SIG += "    }" + $L
    $GRADLE = $GRADLE -replace '(\s+buildTypes\s*\{)', "$SIG`$1"
    $GRADLE = $GRADLE -replace '(buildTypes\s*\{[^}]*?release\s*\{)', '$1' + $L + "            signingConfig signingConfigs.release"
    [System.IO.File]::WriteAllText($GRADLE_PATH, $GRADLE, (New-Object System.Text.UTF8Encoding $false))
    Write-Host "      Signing config injectee" -ForegroundColor Green
} else {
    Write-Host "      OK - deja presente" -ForegroundColor Green
}

$GRADLE = Get-Content $GRADLE_PATH -Raw
$GRADLE = $GRADLE -replace 'versionCode \d+', 'versionCode 7'
$GRADLE = $GRADLE -replace 'versionName "[^"]*"', 'versionName "1.5.0"'
[System.IO.File]::WriteAllText($GRADLE_PATH, $GRADLE, (New-Object System.Text.UTF8Encoding $false))

$PROPS = "$ANDROID_DIR\gradle.properties"
$PC = Get-Content $PROPS -Raw -ErrorAction SilentlyContinue
if (-not $PC) { $PC = "" }
$KVPAIRS = @{
    "org.gradle.jvmargs" = "-Xmx4096m -XX:MaxMetaspaceSize=512m"
    "org.gradle.parallel" = "true"
    "newArchEnabled" = "false"
}
foreach ($k in $KVPAIRS.Keys) {
    $v = $KVPAIRS[$k]
    if ($PC -match "(?m)^$k=") {
        $PC = $PC -replace "(?m)^$k=.*", "$k=$v"
    } else {
        $PC += [System.Environment]::NewLine + "$k=$v"
    }
}
[System.IO.File]::WriteAllText($PROPS, $PC, (New-Object System.Text.UTF8Encoding $false))

# ── 3. Gradle Build ───────────────────────────────────────────────────────────
Write-Host "[3/4] Gradle assembleRelease (arm64)..." -ForegroundColor Cyan
$env:NODE_OPTIONS     = "--max-old-space-size=8192"
$env:GRADLE_OPTS      = "-Xmx3g -XX:MaxMetaspaceSize=512m"
$env:_JAVA_OPTIONS    = "-Xmx3g"
& "$ANDROID_DIR\gradlew.bat" -p $ANDROID_DIR assembleRelease --no-daemon -PreactNativeArchitectures=arm64-v8a --build-cache
if ($LASTEXITCODE -ne 0) { throw "Build Gradle echoue" }

$APK_MB   = [math]::Round((Get-Item $APK_OUT).Length / 1MB, 1)
$MINS     = [math]::Round(((Get-Date) - $START).TotalMinutes, 1)
Write-Host "      APK $APK_MB MB en ${MINS}min" -ForegroundColor Green

# ── 4. Upload ─────────────────────────────────────────────────────────────────
if ($SkipUpload) {
    Write-Host "[4/4] Upload ignore (-SkipUpload)" -ForegroundColor Yellow
    Write-Host "APK local : $APK_OUT" -ForegroundColor White
    Start-Process explorer.exe (Split-Path $APK_OUT)
} else {
    Write-Host "[4/4] Upload APK vers lnsgroup.dev..." -ForegroundColor Cyan

    $GCP_DEST = "elise@34.9.153.144:/home/elise/Elise/downloads/marcus-vance-latest.apk"
    $SSH_KEY  = "C:\Users\User\.ssh\elise_gcp"
    # ── SCP vers GCP avec version horodatée ──────────────────────────────────
    $VERSION  = (Get-Date).ToString("yyyyMMdd_HHmm")
    $GCP_VERSIONED = "elise@34.9.153.144:/home/elise/Elise/downloads/marcus-vance-v$VERSION.apk"

    Write-Host "      SCP vers GCP (latest + archive v$VERSION)..." -ForegroundColor Cyan

    # Copie comme latest
    & scp -i $SSH_KEY -o StrictHostKeyChecking=no $APK_OUT $GCP_DEST
    if ($LASTEXITCODE -ne 0) { Write-Host "  SCP latest echoue" -ForegroundColor Red; exit 1 }

    # Copie comme version archivée (rotation gérée côté serveur)
    & scp -i $SSH_KEY -o StrictHostKeyChecking=no $APK_OUT $GCP_VERSIONED

    Write-Host "      Upload OK" -ForegroundColor Green
    Write-Host ""
    Write-Host "======================================" -ForegroundColor Green
    Write-Host " APK disponible :" -ForegroundColor Green
    Write-Host " $DOWNLOAD" -ForegroundColor White
    Write-Host "======================================" -ForegroundColor Green
    Write-Host ""
    Start-Process $DOWNLOAD
}

$TOTAL = [math]::Round(((Get-Date) - $START).TotalMinutes, 1)
Write-Host "Termine en ${TOTAL} min total" -ForegroundColor Cyan
