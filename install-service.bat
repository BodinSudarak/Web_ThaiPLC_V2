@echo off
REM Auto-start on boot (right-click > Run as administrator)
cd /d "%~dp0"
schtasks /Create /TN "ThaiPLC IoT V2" /TR "\"%~dp0start.bat\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F
netsh advfirewall firewall add rule name="ThaiPLC IoT V2 8090" dir=in action=allow protocol=TCP localport=8090
echo.
echo Done: auto-start on boot is set and firewall port 8090 is open.
echo To start now, run:  schtasks /Run /TN "ThaiPLC IoT V2"
echo To stop, run:       schtasks /End /TN "ThaiPLC IoT V2"
pause
