using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        bool check = args.SequenceEqual(new[] { "--self-test" });
        using var form = new Form
        {
            Text = "Katana Type",
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath),
            StartPosition = FormStartPosition.CenterScreen,
            BackColor = Color.Black,
            ClientSize = new Size(1280, 800),
            MinimumSize = new Size(720, 540),
            WindowState = check ? FormWindowState.Normal : FormWindowState.Maximized,
            Opacity = check ? 0 : 1,
            ShowInTaskbar = !check
        };
        var view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.Black };
        form.Controls.Add(view);
        string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                   "KatanaType", check ? "Test" : "Player");
        const string host = "katana-type.local";
        int status = 0;
        form.Shown += async (_, _) =>
        {
            try
            {
                var env = await CoreWebView2Environment.CreateAsync(null, data);
                if (form.IsDisposed) return;
                await view.EnsureCoreWebView2Async(env);
                var core = view.CoreWebView2;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.NewWindowRequested += (_, e) => e.Handled = true;
                core.NavigationStarting += (_, e) =>
                    e.Cancel = !e.Uri.StartsWith("https://" + host + "/", StringComparison.OrdinalIgnoreCase);
                var game = Path.Combine(AppContext.BaseDirectory, "game");
                core.SetVirtualHostNameToFolderMapping(host, game, CoreWebView2HostResourceAccessKind.Deny);
                var loaded = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                core.NavigationCompleted += (_, e) => loaded.TrySetResult(e.IsSuccess);
                core.Navigate("https://" + host + "/index.html");
                if (!await loaded.Task.WaitAsync(TimeSpan.FromSeconds(20)))
                    throw new Exception("Не удалось открыть файлы игры.");
                view.Focus();
                if (check)
                {
                    core.IsMuted = true;
                    await Task.Delay(350);
                    string passed = await core.ExecuteScriptAsync("""
                        (() => {
                          preferences.lang = 'ru';
                          preferences.length = 'all';
                          preferences.auto = false;
                          preferences.sounds = true;
                          if (dictionary.ru.length < 1500 || dictionary.en.length < 1500) return false;
                          if (document.querySelectorAll('#themes button').length !== 8) return false;
                          if (document.querySelectorAll('#voice option').length !== 6) return false;
                          if (document.querySelectorAll('#typeface option').length !== 6) return false;
                          reset(true);
                          for (const c of 'каташа') enter(c);
                          if (round.stats(performance.now()).wpm || !document.querySelector('.error')) return false;
                          enter(' ');
                          if (round.credit || round.cuts || document.querySelector('.strike')) return false;
                          for (const c of 'ветер ') enter(c);
                          return round.cuts === 1 && round.credit === 6 && !!document.querySelector('.strike')
                              && document.fonts.check('40px Dot', 'ветер') && !!audioContext
                              && blade.getChannelData(0).some(sample => Math.abs(sample) > 0.6);
                        })()
                        """);
                    if (passed != "true") throw new Exception("Проверка игрового поля не пройдена.");
                    form.Close();
                }
            }
            catch (Exception ex)
            {
                if (form.IsDisposed) return;
                status = 1;
                if (check) Console.Error.WriteLine(ex);
                else MessageBox.Show("Не удалось запустить игру. Проверьте установку Microsoft Edge WebView2 Runtime.\n\n" + ex.Message,
                                     "Katana Type", MessageBoxButtons.OK, MessageBoxIcon.Error);
                form.Close();
            }
        };
        Application.Run(form);
        return status;
    }
}
