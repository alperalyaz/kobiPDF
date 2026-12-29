import { execFile } from 'node:child_process'

/** Printer names can hold Turkish letters; base64 keeps them safe from the console code page. */
const SCRIPT = `
$v = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows').Device
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$v"))
`

/** Name of the Windows default printer, or null. Electron's printer list does not say which one it is. */
export function defaultPrinterName(): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', SCRIPT],
      { windowsHide: true, timeout: 5000 },
      (err, stdout) => {
        // "Printer name,winspool,Ne02:" - the name itself may contain commas.
        const device = err ? '' : Buffer.from(stdout.trim(), 'base64').toString('utf8')
        resolve(device.split(',').slice(0, -2).join(',') || null)
      }
    )
  })
}
