@echo off
rem ==========================================================================
rem  AutoSupers - uninstaller Premiere Pro (Windows)
rem ==========================================================================
setlocal EnableExtensions
chcp 65001 >nul
title AutoSupers - Uninstall

set "DEST=%APPDATA%\Adobe\CEP\extensions\com.autosupers.panel"
set "DATA=%APPDATA%\AutoSupers"

echo.
echo  ==============================================
echo     AutoSupers untuk Premiere Pro  -  Uninstall
echo  ==============================================
echo.

if not exist "%DEST%" if not exist "%DATA%" (
  echo  AutoSupers tidak terpasang. Tidak ada yang perlu dihapus.
  goto :end
)

:checkpremiere
tasklist /FI "IMAGENAME eq Adobe Premiere Pro.exe" 2>nul | find /I "Adobe Premiere Pro.exe" >nul
if not errorlevel 1 (
  echo  [!] Premiere Pro sedang terbuka.
  echo      Tutup Premiere dulu, lalu tekan tombol apa saja untuk lanjut.
  pause >nul
  goto :checkpremiere
)

if exist "%DEST%" (
  echo  Menghapus panel AutoSupers...
  rmdir /s /q "%DEST%"
  if exist "%DEST%" (
    echo  [X] Gagal menghapus %DEST%
    echo      Pastikan Premiere sudah ditutup, lalu coba lagi.
    goto :end
  )
  echo  OK, panel sudah dihapus.
)

if exist "%DATA%" (
  echo.
  echo  Model suara Whisper (sekitar 550 MB^) masih tersimpan di:
  echo    %DATA%
  echo  Kalau disimpan, install ulang tidak perlu mengunduhnya lagi.
  choice /C YN /N /M "  Hapus juga model suaranya? [Y/N] "
  if not errorlevel 2 (
    rmdir /s /q "%DATA%"
    echo  Model suara dihapus.
  ) else (
    echo  Model suara disimpan.
  )
)
echo.
echo  Catatan: izin panel tanpa tanda tangan (PlayerDebugMode) dibiarkan menyala,
echo  karena mungkin dipakai panel lain. Project dan supers di timeline tidak disentuh.

:end
echo.
echo  Tekan tombol apa saja untuk menutup jendela ini.
pause >nul
endlocal
