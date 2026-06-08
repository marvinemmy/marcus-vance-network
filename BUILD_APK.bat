@echo off
chcp 65001 > nul
echo ============================================================
echo  MarcusVanceNetwork APK Build - Attempt 4
echo  workers=1, in-process Kotlin, no-daemon
echo  Started: %DATE% %TIME%
echo ============================================================
cd /d "C:\Users\User\MarcusVanceNetwork\android"
call gradlew.bat assembleRelease --no-daemon --max-workers 1 --info > "C:\Users\User\MarcusVanceNetwork\build4.log" 2>&1
echo.
echo ============================================================
echo BUILD FINISHED - Exit code: %ERRORLEVEL%
echo Finished: %DATE% %TIME%
echo ============================================================
if exist "app\build\outputs\apk\release\app-release.apk" (
  echo SUCCESS: APK found!
  copy "app\build\outputs\apk\release\app-release.apk" "C:\Users\User\Desktop\MarcusVance.apk"
  echo Copied to Desktop: MarcusVance.apk
) else (
  echo FAILED: No APK generated. Check build4.log for errors.
)
pause
