using System;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed class DirectorHost : Form {
    readonly WebView2 view = new WebView2();
    readonly string home;
    DirectorHost(string url) {
        home = url;
        Text = "Narralens";
        Width = 1360;
        Height = 860;
        StartPosition = FormStartPosition.CenterScreen;
        view.Dock = DockStyle.Fill;
        Controls.Add(view);
    }
    protected override async void OnShown(EventArgs e) {
        base.OnShown(e);
        try {
            var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                      "Narralens", "WebProfile");
            var env = await CoreWebView2Environment.CreateAsync(null, folder);
            await view.EnsureCoreWebView2Async(env);
            var web = view.CoreWebView2;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.IsWebMessageEnabled = false;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.NavigationStarting += (s,a) => a.Cancel = !a.Uri.StartsWith(home,StringComparison.Ordinal);
            web.NewWindowRequested += (s,a) => a.Handled = true;
            web.PermissionRequested += (s,a) => {
                a.SavesInProfile = false;
                if (!a.Uri.StartsWith(home,StringComparison.Ordinal) ||
                    a.PermissionKind != CoreWebView2PermissionKind.Microphone)
                    a.State = CoreWebView2PermissionState.Deny;
            };
            web.NavigationCompleted += (s,a) => {
                if (a.IsSuccess) Text = "Narralens · 导演台";
                else if (a.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled &&
                         MessageBox.Show("无法连接本机导演台，重试？","Narralens",MessageBoxButtons.RetryCancel)==DialogResult.Retry)
                    web.Navigate(home);
            };
            web.Navigate(home);
        } catch (Exception) {
            if (!IsDisposed) MessageBox.Show("无法启动 WebView2，请检查本机运行环境。","Narralens");
            Close();
        }
    }
    [STAThread] static int Main() {
        string url = Console.ReadLine();
        if (url == null || !System.Text.RegularExpressions.Regex.IsMatch(url,
            @"\Ahttp://127\.0\.0\.1:[0-9]{1,5}/[A-Za-z0-9_-]+/\z")) return 2;
        Application.EnableVisualStyles();
        Application.Run(new DirectorHost(url));
        return 0;
    }
}
