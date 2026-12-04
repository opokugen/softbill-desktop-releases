using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;

internal static class Bootstrap {
    [STAThread]
    static int Main() {
        Application.EnableVisualStyles();
        var window = new Form { Text = "SoftBill Desktop Setup", Width = 425, Height = 128,
            StartPosition = FormStartPosition.CenterScreen, FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false, MinimizeBox = false, ControlBox = false };
        var title = new Label {Text = "Preparing the SoftBill setup wizard…", Left = 18, Top = 16, Width = 375, Font = SystemFonts.MessageBoxFont };
        window.Controls.Add(title);
        window.Controls.Add(new ProgressBar { Left = 18, Top = 48, Width = 374, Height = 12, Style = ProgressBarStyle.Marquee });
        int code = 1;
        window.Shown += async (sender,args) => {
            string temp = Path.Combine(Path.GetTempPath(), "SoftBill-" + Guid.NewGuid().ToString("N"));
            string log = Path.Combine(Path.GetTempPath(), "SoftBill-setup-" + Guid.NewGuid().ToString("N") + ".log");
            try {
                Directory.CreateDirectory(temp);
                string file = Path.Combine(temp,"SoftBill Desktop.msi");
                await Task.Run(() => {
                    using(var input=Assembly.GetExecutingAssembly().GetManifestResourceStream("SoftBillSetup"))
                    using(var dst=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)) input.CopyTo(dst);
                    using(var input=File.OpenRead(file))
                    using(var hash=SHA256.Create()) {
                        string value=BitConverter.ToString(hash.ComputeHash(input)).Replace("-","");
                        if(!String.Equals(value,Payload.Hash,StringComparison.OrdinalIgnoreCase))
                            throw new InvalidDataException("The installer could not be verified. Download SoftBill again.");
                    }
                });
                var start=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"msiexec.exe"),
                    "/i \""+file+"\" /L*v \""+log+"\"") {UseShellExecute=false};
                using(var proc=Process.Start(start)) {
                    window.Hide();
                    await Task.Run(()=>proc.WaitForExit());
                    code=proc.ExitCode;
                }
                if(code!=0 && code!=1602 && code!=3010)
                    MessageBox.Show("Setup could not finish. Windows Installer code "+code+".\n\nSetup log: "+log, "SoftBill Desktop Setup",MessageBoxButtons.OK,MessageBoxIcon.Error);
            } catch(Exception error) {
                MessageBox.Show(error.Message, "SoftBill Desktop Setup",MessageBoxButtons.OK,MessageBoxIcon.Error);
            } finally {
                try { if(Directory.Exists(temp))Directory.Delete(temp,true); } catch(IOException) {} catch(UnauthorizedAccessException) {}
                window.Close();
            }
        };
        Application.Run(window);
        return code;
    }
}
