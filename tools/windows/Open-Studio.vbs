Option Explicit
Dim fs, shell, root, q, cmd, rc
Set fs = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fs.GetParentFolderName(fs.GetParentFolderName(fs.GetParentFolderName(WScript.ScriptFullName)))
shell.CurrentDirectory = root
q = Chr(34)
cmd = q & fs.BuildPath(root, "Narralens.cmd") & q & " --desktop"
If WScript.Arguments.Count > 0 Then
  If WScript.Arguments(0) = "--check" Then cmd = q & fs.BuildPath(root, "Narralens.cmd") & q & " --check"
End If
rc = shell.Run(cmd, 0, True)
If rc <> 0 Then MsgBox "Could not open Narralens. Run Narralens.cmd --check in the project folder.", 48, "Narralens"
WScript.Quit rc
