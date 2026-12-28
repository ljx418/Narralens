# Windows Shell Common Item Dialog. Ctrl+L accepts a pasted local folder.
param([switch]$Check)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NarralensFolders {
    [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
    class FileOpenDialog {}
    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem {
        void BindToHandler(); void GetParent();
        void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string path);
    }
    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFileDialog {
        [PreserveSig] int Show(IntPtr owner);
        void SetFileTypes(); void SetFileTypeIndex(); void GetFileTypeIndex();
        void Advise(); void Unadvise();
        void SetOptions(uint options); void GetOptions(out uint options);
        void SetDefaultFolder(); void SetFolder(); void GetFolder(); void GetCurrentSelection();
        void SetFileName(); void GetFileName();
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel(); void SetFileNameLabel(); void GetResult(out IShellItem result);
    }
    public static string Pick(bool check, IntPtr owner) {
        var d = (IFileDialog)new FileOpenDialog();
        IShellItem item = null;
        try {
            uint flags;
            d.GetOptions(out flags);
            // FOS_PICKFOLDERS, FORCEFILESYSTEM, PATHMUSTEXIST, DONTADDTORECENT
            d.SetOptions(flags | 0x20 | 0x40 | 0x800 | 0x2000000);
            d.SetTitle("Narralens  |  Ctrl + L   \u7c98\u8d34\u6587\u4ef6\u5939\u8def\u5f84");
            if(check) return "OK";
            int hr = d.Show(owner);
            if(hr == unchecked((int)0x800704C7)) return null;
            Marshal.ThrowExceptionForHR(hr);
            d.GetResult(out item);
            string path;
            item.GetDisplayName(0x80058000, out path);
            return path;
        } finally {
            if(item != null) Marshal.ReleaseComObject(item);
            Marshal.ReleaseComObject(d);
        }
    }
}
'@
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object Windows.Forms.Form
$form.Text = 'Narralens · 选择文件夹'
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MinimizeBox = $false
$form.MaximizeBox = $false
$form.Font = New-Object Drawing.Font('Microsoft YaHei UI',10)
$form.ClientSize = New-Object Drawing.Size(570,186)
$form.AutoScaleMode = 'Dpi'
$form.BackColor = [Drawing.Color]::FromArgb(248,246,238)
function Add-Field($type,$text,$left,$top,$width,$height) {
    $field=New-Object "Windows.Forms.$type"
    $field.Text=$text
    $field.SetBounds($left,$top,$width,$height)
    $form.Controls.Add($field)
    return $field
}
$label=Add-Field Label '粘贴文件夹路径，或浏览本机目录' 22 18 530 25
$inputBox=Add-Field TextBox '' 22 52 430 30
$inputBox.Name='folderPath'
$browse=Add-Field Button '浏览…' 462 49 86 32
$hint=Add-Field Label '支持带引号的本地路径。按 Enter 确认，Esc 取消。' 22 88 530 27
$cancel=Add-Field Button '取消' 345 130 90 34
$ok=Add-Field Button '选择文件夹' 445 130 103 34
$ok.BackColor=[Drawing.Color]::FromArgb(31,78,61)
$ok.ForeColor=[Drawing.Color]::White
$ok.FlatStyle='Flat'
$cancel.DialogResult='Cancel'
$form.AcceptButton=$ok
$form.CancelButton=$cancel
$form.Add_Shown({$form.Activate();$inputBox.Focus()|Out-Null})
$browse.Add_Click({
    $chosen=[NarralensFolders]::Pick($false,$form.Handle)
    if($chosen){$inputBox.Text=$chosen;$inputBox.SelectAll();$inputBox.Focus()|Out-Null}
})
$ok.Add_Click({
    $value=$inputBox.Text.Trim().Trim('"')
    if ($value -match '^[a-zA-Z]:[\\/].+' -and [IO.Directory]::Exists($value)){
        $path=[IO.Path]::GetFullPath($value)
        if($path.TrimEnd('\') -ne [IO.Path]::GetPathRoot($path).TrimEnd('\')){
            $form.Tag=$path
            $form.DialogResult='OK'
            return
        }
    }
    $hint.ForeColor=[Drawing.Color]::DarkRed
    $hint.Text='目录不可用。请选择本机已有的子文件夹，检查盘符或外接硬盘。'
    $inputBox.Focus()|Out-Null
})
try {
    if ($Check) {
        $null=[NarralensFolders]::Pick($true,[IntPtr]::Zero)
        $inputBox.Text='"'+$PSScriptRoot+'"'
        $form.Add_Shown({$ok.PerformClick();if(!$form.Tag){$form.Close()}})
    }
    if($form.ShowDialog() -eq 'OK'){
        if($Check){if($form.Tag -ne $PSScriptRoot){throw 'Path mismatch'};[Console]::WriteLine('OK')}
        else{[Console]::WriteLine($form.Tag)}
    }elseif($Check){throw 'No path'}
}finally{$form.Dispose()}
