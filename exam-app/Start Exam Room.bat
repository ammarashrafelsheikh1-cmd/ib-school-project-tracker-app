@echo off
setlocal
title Exam Room
rem Windows: double-click this file.

rem pushd also works when the folder is on a network drive.
pushd "%~dp0"
if errorlevel 1 goto missing
if not exist "server.js" goto missing
if not exist "tools\start.js" goto missing

rem Look in this folder first, then in the usual places. A window opened just after
rem installing Node.js does not know about it yet, so its usual folder is checked too.
set "NODE="
if exist "node\node.exe" set "NODE=node\node.exe"
if not defined NODE for %%N in (node.exe) do if not "%%~$PATH:N"=="" set "NODE=%%~$PATH:N"
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%LocalAppData%\Programs\nodejs\node.exe" set "NODE=%LocalAppData%\Programs\nodejs\node.exe"
if not defined NODE goto nonode

"%NODE%" "tools\start.js"
if errorlevel 4 goto failed
if errorlevel 3 goto oldnode
if errorlevel 1 goto failed
goto done

:nonode
echo.
echo Exam Room needs a free program called Node.js, and this computer does not have it.
echo.
echo 1. Go to https://nodejs.org and download the version marked LTS.
echo 2. Open the downloaded file and follow the steps.
echo 3. Double-click "Start Exam Room" again.

:oldnode
echo.
echo On a school computer you may need to ask IT staff to install it.
echo.
echo Press any key to open nodejs.org in the browser, or close this window.
pause >nul
start "" "https://nodejs.org/en/download"
goto end

:missing
echo.
echo Some Exam Room files are missing next to this one.
echo If you opened it from inside a zip file, close this window, right-click the
echo zip file, choose Extract All, and start it from the new folder.
echo.
pause
goto end

:failed
echo.
echo Exam Room could not start or stopped by itself. The reason is shown above.

:done
echo.
pause

:end
popd
endlocal
