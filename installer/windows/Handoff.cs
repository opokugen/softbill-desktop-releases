using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

internal static class Product {
    [DllImport("msi.dll",CharSet=CharSet.Unicode)] static extern uint MsiEnumRelatedProducts(string upgrade,uint reserved,uint index,StringBuilder product);
    [DllImport("msi.dll",CharSet=CharSet.Unicode)] static extern int MsiGetComponentPath(string product,string component,StringBuilder path,ref uint length);
    [DllImport("msi.dll",CharSet=CharSet.Unicode)] static extern uint MsiGetProductInfo(string product,string property,StringBuilder result,ref uint length);
    public static string Location(out Version version) {
        version=null;
        var product=new StringBuilder(40);
        for(uint i=0;MsiEnumRelatedProducts(Identities.Family,0,i,product)==0;i++){
            var path=new StringBuilder(32767);uint size=(uint)path.Capacity;
            if(MsiGetComponentPath(product.ToString(),Identities.Binary,path,ref size)!=3)continue;
            var text=new StringBuilder(256);size=(uint)text.Capacity;
            if(MsiGetProductInfo(product.ToString(),"VersionString",text,ref size)!=0||!Version.TryParse(text.ToString(),out version))continue;
            if(File.Exists(path.ToString())&&Path.GetFileName(path.ToString()).Equals("SoftBill.exe",StringComparison.OrdinalIgnoreCase))return path.ToString();
        }
        return null;
    }
    public static bool WaitUntilClosed(string target,int milliseconds){
        var clock=Stopwatch.StartNew();
        do{
            bool open=false;
            foreach(var proc in Process.GetProcessesByName("SoftBill"))using(proc){
                try{if(String.Equals(proc.MainModule.FileName,target,StringComparison.OrdinalIgnoreCase))open=true;}
                catch(InvalidOperationException){} catch(System.ComponentModel.Win32Exception){}
            }
            if(!open)return true;
            Thread.Sleep(250);
        }while(clock.ElapsedMilliseconds<milliseconds);
        return false;
    }
    public static int Install(string file,string target,string log,bool quiet){
        string arguments="/i \""+file+"\" /norestart /L*v \""+log+"\"";
        if(quiet)arguments+=" /qn MSIRESTARTMANAGERCONTROL=Disable INSTALLFOLDER=\""+Path.GetDirectoryName(target)+"\"";
        using(var process=Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"msiexec.exe"),arguments){UseShellExecute=false})){
            process.WaitForExit();return process.ExitCode;
        }
    }
}
internal static class Handoff {
    static void Ready(string text){Console.WriteLine(text);Console.Out.Flush();}
    public static int Main(string[] args) {
        if(args.Length!=7)return 2;
        bool ready=false,reopen=args[5]=="restart";
        string target=Path.GetFullPath(args[4]),result=args[6];
        try {
            using(var mutex=new Mutex(false,@"Local\SoftBillDesktopUpdate")){
                if(!mutex.WaitOne(0))throw new IOException("Another SoftBill update is running.");
                Version previous;
                string installed=Product.Location(out previous);
                if(!String.Equals(installed,target,StringComparison.OrdinalIgnoreCase)||previous>=new Version(args[3]))
                    throw new IOException("Open SoftBill Desktop from its installed Start menu shortcut to update it.");
                using(var parent=Process.GetProcessById(Int32.Parse(args[0])))
                using(var bytes=new FileStream(args[1],FileMode.Open,FileAccess.Read,FileShare.Read))
                using(var sha=SHA256.Create()){
                    if(!String.Equals(BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-",""),args[2],StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("The downloaded update changed. Download it again.");
                    Ready("READY");ready=true;
                    if(!parent.WaitForExit(120000))throw new IOException("SoftBill is still open. Try again.");
                    // Do not let Restart Manager close a newly reopened window with unsaved work.
                    if(!Product.WaitUntilClosed(target,10000))throw new IOException("SoftBill reopened before installation.");
                    int code=Product.Install(args[1],target,Path.Combine(Path.GetDirectoryName(result),"last-install.log"),true);
                    if(code!=0&&code!=3010)throw new IOException("Windows Installer returned "+code+". Your installer log is in the SoftBill updates folder.");
                    Version actual;
                    if(!String.Equals(Product.Location(out actual),target,StringComparison.OrdinalIgnoreCase)||actual!=new Version(args[3]))
                        throw new IOException("Windows did not confirm the installed version.");
                    File.WriteAllText(result,"ok");
                    if(reopen)Process.Start(new ProcessStartInfo(target){UseShellExecute=true});
                }
            }
            return 0;
        }catch(Exception e){
            if(!ready)Ready(e.Message);
            else {
                File.WriteAllText(result,"error: "+e.Message);
                if(reopen&&File.Exists(target))Process.Start(new ProcessStartInfo(target){UseShellExecute=true});
            }
            return 1;
        }
    }
}
