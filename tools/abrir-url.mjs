// Abre una URL de Atalaya en el navegador del PM y, en Windows, trae su ventana al frente: quien la abre es un proceso
// en segundo plano (el MCP que lanza Claude Desktop) y Windows, si no, deja la pestaña abierta detrás.
import { spawn } from "node:child_process";

// Espera a que alguna ventana de navegador muestre la pestaña «Atalaya» y la pone delante. La pulsación de ALT es la
// forma habitual de que Windows permita a un proceso en segundo plano cambiar la ventana activa.
const AL_FRENTE = `
Add-Type @'
using System; using System.Runtime.InteropServices;
public class W {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
}
'@
for ($i = 0; $i -lt 30; $i++) {
  $p = Get-Process chrome, msedge, firefox, brave, opera -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like 'Atalaya*' } | Select-Object -First 1
  if ($p) {
    if ([W]::IsIconic($p.MainWindowHandle)) { [void][W]::ShowWindowAsync($p.MainWindowHandle, 9) }
    [W]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    [void][W]::SetForegroundWindow($p.MainWindowHandle)
    break
  }
  Start-Sleep -Milliseconds 200
}
`;

const lanzar = (cmd, args, opciones = {}) => {
  const c = spawn(cmd, args, { stdio: "ignore", ...opciones });
  c.on("error", () => {});
  c.unref();
};

export function abrirUrl(url) {
  if (process.platform !== "win32") return lanzar(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true });
  // Sin windowsHide: el Explorador lo respetaría y abriría oculto
  lanzar("explorer.exe", [url], { detached: true });
  lanzar("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(AL_FRENTE, "utf16le").toString("base64")], { windowsHide: true });
}
