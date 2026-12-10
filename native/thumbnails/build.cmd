@echo off
rem Builds the Explorer PDF thumbnail provider into build\thumbnails\.
rem Needs the MSVC x64 tools on PATH (a "x64 Native Tools" prompt, or ilammy/msvc-dev-cmd in CI).
rem   kobiPDFThumbs.dll       - the real handler, packaged into the Store build
rem   stub\kobiPDFThumbs.dll - test handler that draws an orange square (not packaged)
setlocal
set SRC=%~dp0
set OUT=%~dp0..\..\build\thumbnails
set OBJ=%TEMP%\kobipdf-thumbs-obj
if not exist "%OUT%\stub" mkdir "%OUT%\stub"
if not exist "%OBJ%" mkdir "%OBJ%"

set CFLAGS=/nologo /std:c++17 /permissive- /EHsc /O2 /MT /W3 /bigobj /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN /DNOMINMAX
set LIBS=windowsapp.lib windowscodecs.lib shlwapi.lib ole32.lib gdi32.lib

cl %CFLAGS% /LD "%SRC%kobiPDFThumbs.cpp" /Fo"%OBJ%\real.obj" /Fe"%OUT%\kobiPDFThumbs.dll" /link /DEF:"%SRC%kobiPDFThumbs.def" %LIBS% || exit /b 1
cl %CFLAGS% /DKOBI_STUB /LD "%SRC%kobiPDFThumbs.cpp" /Fo"%OBJ%\stub.obj" /Fe"%OUT%\stub\kobiPDFThumbs.dll" /link /DEF:"%SRC%kobiPDFThumbs.def" %LIBS% || exit /b 1
del /q "%OUT%\*.exp" "%OUT%\*.lib" "%OUT%\stub\*.exp" "%OUT%\stub\*.lib" 2>nul
echo Built %OUT%\kobiPDFThumbs.dll
