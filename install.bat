@echo off
rem ==========================================================================
rem  AutoSupers - installer Premiere Pro (Windows)
rem  Klik dua kali file ini. Tidak perlu hak Administrator.
rem ==========================================================================
setlocal EnableExtensions
chcp 65001 >nul
title AutoSupers - Install
cd /d "%~dp0"

set "SRC=%~dp0"
set "DEST=%APPDATA%\Adobe\CEP\extensions\com.autosupers.panel"
set "MODELS=%APPDATA%\AutoSupers\models"
set "KEEP=%TEMP%\autosupers-bin-keep"
set "FFZIP_URL=https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"
set "MODEL_FILE=ggml-large-v3-turbo-q5_0.bin"
set "MODEL_URL=https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin"
set "MODEL_SHA=394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2"
set "VAD_FILE=ggml-silero-v5.1.2.bin"
set "VAD_URL=https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin"

echo.
echo  ==============================================
echo     AutoSupers untuk Premiere Pro  -  Install
echo  ==============================================
echo.

if not exist "%SRC%premiere\CSXS\manifest.xml" goto :missing
if not exist "%SRC%core\index.js" goto :missing
if not exist "%SRC%bin\win-x64\whisper-cli.exe" goto :missing

rem --- Premiere harus ditutup supaya panel lama tidak terkunci ------------
:checkpremiere
tasklist /FI "IMAGENAME eq Adobe Premiere Pro.exe" 2>nul | find /I "Adobe Premiere Pro.exe" >nul
if not errorlevel 1 (
  echo  [!] Premiere Pro sedang terbuka.
  echo      Tutup Premiere dulu, lalu tekan tombol apa saja untuk lanjut.
  pause >nul
  goto :checkpremiere
)

rem --- 1. Salin panel -----------------------------------------------------
echo  [1/4] Memasang panel AutoSupers...
if exist "%KEEP%" rmdir /s /q "%KEEP%"
rem ffmpeg yang pernah diunduh installer disimpan, supaya update tidak mengunduh ulang.
if exist "%DEST%\bin\ffmpeg.exe" (
  mkdir "%KEEP%" >nul 2>&1
  copy /y "%DEST%\bin\ff*.exe" "%KEEP%\" >nul
)
if exist "%DEST%" rmdir /s /q "%DEST%"
mkdir "%DEST%" >nul 2>&1
xcopy "%SRC%premiere" "%DEST%\" /e /i /q /y >nul
if errorlevel 1 goto :copyfail
xcopy "%SRC%core" "%DEST%\core\" /e /i /q /y >nul
if errorlevel 1 goto :copyfail
xcopy "%SRC%bin\win-x64" "%DEST%\bin\win-x64\" /e /i /q /y >nul
if errorlevel 1 goto :copyfail
if exist "%KEEP%\ffmpeg.exe" (
  copy /y "%KEEP%\ff*.exe" "%DEST%\bin\" >nul
  rmdir /s /q "%KEEP%"
)
echo        OK  -^> %DEST%

rem --- 2. Izinkan panel (extension belum ditandatangani) ---------------------
echo  [2/4] Mengizinkan panel di Premiere...
for %%v in (9 10 11 12 13) do (
  reg add "HKCU\Software\Adobe\CSXS.%%v" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
)
echo        OK

rem --- 3. Model suara Whisper -------------------------------------------------
echo  [3/4] Memeriksa model suara Whisper...
if not exist "%MODELS%" mkdir "%MODELS%" >nul 2>&1
call :checkhash "%MODELS%\%MODEL_FILE%"
if not errorlevel 1 (
  echo        Model sudah ada.
  goto :vad
)
rem Model di folder "models" sebelah installer: disalin, tanpa unduh.
if exist "%SRC%models\%MODEL_FILE%" (
  echo        Menyalin model dari folder installer...
  copy /y "%SRC%models\%MODEL_FILE%" "%MODELS%\%MODEL_FILE%" >nul
  call :checkhash "%MODELS%\%MODEL_FILE%"
  if not errorlevel 1 (
    echo        OK
    goto :vad
  )
  echo        [!] Model di folder installer rusak, mengunduh ulang...
)
echo        Mengunduh model (sekitar 550 MB, sekali saja)...
if exist "%MODELS%\%MODEL_FILE%.part" del /q "%MODELS%\%MODEL_FILE%.part"
where curl.exe >nul 2>&1
if not errorlevel 1 (
  curl.exe -fL --progress-bar -o "%MODELS%\%MODEL_FILE%.part" "%MODEL_URL%"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;" ^
    "Invoke-WebRequest -UseBasicParsing -Uri '%MODEL_URL%' -OutFile '%MODELS%\%MODEL_FILE%.part'"
)
call :checkhash "%MODELS%\%MODEL_FILE%.part"
if errorlevel 1 (
  if exist "%MODELS%\%MODEL_FILE%.part" del /q "%MODELS%\%MODEL_FILE%.part"
  echo.
  echo  [X] Model gagal diunduh atau rusak. Cek koneksi internet lalu jalankan install.bat lagi.
  goto :end
)
move /y "%MODELS%\%MODEL_FILE%.part" "%MODELS%\%MODEL_FILE%" >nul
echo        OK

:vad
if exist "%MODELS%\%VAD_FILE%" goto :ffmpeg
if exist "%SRC%models\%VAD_FILE%" (
  copy /y "%SRC%models\%VAD_FILE%" "%MODELS%\%VAD_FILE%" >nul
  goto :ffmpeg
)
where curl.exe >nul 2>&1
if not errorlevel 1 (
  curl.exe -fsSL -o "%MODELS%\%VAD_FILE%" "%VAD_URL%" || echo        [!] Model deteksi suara gagal diunduh (tidak wajib^).
)

rem --- 4. ffmpeg -------------------------------------------------------------
:ffmpeg
echo  [4/4] Memeriksa ffmpeg...
set "FFOK="
if exist "%DEST%\bin\ffmpeg.exe" set "FFOK=1"
if not defined FFOK (
  where ffmpeg >nul 2>&1 && set "FFOK=1"
)
if not defined FFOK (
  if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe" set "FFOK=1"
)
if defined FFOK (
  echo        ffmpeg sudah ada.
  goto :done
)

echo        ffmpeg belum ada. Mengunduh ffmpeg (sekitar 120 MB^)...
echo        Sumber: %FFZIP_URL%
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue';" ^
  "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;" ^
  "$zip=Join-Path $env:TEMP 'autosupers-ffmpeg.zip'; $dir=Join-Path $env:TEMP 'autosupers-ffmpeg';" ^
  "Invoke-WebRequest -UseBasicParsing -Uri '%FFZIP_URL%' -OutFile $zip;" ^
  "if (Test-Path $dir) { Remove-Item $dir -Recurse -Force };" ^
  "Expand-Archive -Path $zip -DestinationPath $dir -Force;" ^
  "$exe=Get-ChildItem $dir -Recurse -Filter ffmpeg.exe | Select-Object -First 1;" ^
  "$bin=Join-Path '%DEST%' 'bin'; New-Item -ItemType Directory -Force -Path $bin | Out-Null;" ^
  "Copy-Item $exe.FullName $bin; Copy-Item (Join-Path $exe.DirectoryName 'ffprobe.exe') $bin;" ^
  "Remove-Item $zip -Force; Remove-Item $dir -Recurse -Force"
if errorlevel 1 (
  echo.
  echo  [!] ffmpeg gagal diunduh. Cek koneksi internet lalu jalankan install.bat lagi,
  echo      atau pasang manual lewat CMD:  winget install ffmpeg
  echo      Panel tetap terpasang, tapi AutoSupers butuh ffmpeg untuk membaca audio.
  goto :end
)
echo        OK  -^> %DEST%\bin

:done
echo.
echo  ----------------------------------------------
echo   Selesai! Buka Premiere Pro, lalu pilih
echo   Window ^> Extensions ^> AutoSupers
echo  ----------------------------------------------
goto :end

rem errorlevel 0 kalau file ada dan SHA-256-nya cocok dengan model resmi.
:checkhash
if not exist "%~1" exit /b 1
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "if ((Get-FileHash -Algorithm SHA256 -LiteralPath '%~1').Hash.ToLower() -eq '%MODEL_SHA%') { exit 0 } else { exit 1 }"
exit /b %errorlevel%

:missing
echo  [X] File installer tidak lengkap.
echo      Pastikan folder "premiere", "core" dan "bin" ada di sebelah install.bat
echo      (ekstrak dulu seluruh isi ZIP, jangan dijalankan dari dalam ZIP).
goto :end

:copyfail
echo  [X] Gagal menyalin file ke %DEST%
echo      Pastikan Premiere sudah ditutup, lalu coba lagi.
goto :end

:end
echo.
echo  Tekan tombol apa saja untuk menutup jendela ini.
pause >nul
endlocal
