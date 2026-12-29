// Janela do Bancada. Liga o servidor (servidor.exe) e mostra a interface dentro do proprio programa.
// Compilado com o csc do Windows, que vai ate o C# 5.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program
{
    const string Name = "Local\\Bancada-";
    public static readonly string Url = "http://localhost:" + (Environment.GetEnvironmentVariable("PORT") ?? "4180");

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var single = new Mutex(false, Name + "programa"))
        using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, Name + "mostrar"))
        using (var shown = new EventWaitHandle(false, EventResetMode.AutoReset, Name + "mostrado"))
        {
            if (!Acquire(single, 0))
            {
                // Ja esta aberto: pede para aquela janela vir para a frente. Se ela estiver fechando, espera a vez.
                show.Set();
                if (shown.WaitOne(1500)) return;
                if (!Acquire(single, 25000)) return;
                show.Reset();
            }
            try { Application.Run(new MainWindow(show, shown)); }
            finally { single.ReleaseMutex(); }
        }
    }
    static bool Acquire(Mutex mutex, int wait)
    {
        try { return mutex.WaitOne(wait); } catch (AbandonedMutexException) { return true; }
    }
    /// Sites externos e o WhatsApp abrem no navegador padrao, onde a pessoa ja tem as contas dela.
    public static void OpenOutside(string address)
    {
        Uri uri;
        if (!Uri.TryCreate(address, UriKind.Absolute, out uri) || (uri.Scheme != "http" && uri.Scheme != "https")) return;
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch (Exception error) { MessageBox.Show(error.Message, "Bancada"); }
    }
    public static bool IsOurs(string address)
    {
        return address == Url || address.StartsWith(Url + "/", StringComparison.OrdinalIgnoreCase);
    }
}

class MainWindow : Form
{
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);

    readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, Visible = false };
    readonly Label opening = new Label { Dock = DockStyle.Fill, Text = "Abrindo o Bancada\u2026", ForeColor = Color.White, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 16) };
    readonly EventWaitHandle show, shown;
    RegisteredWaitHandle listener;
    CoreWebView2Environment environment;
    Process server;
    bool closing;

    public MainWindow(EventWaitHandle show, EventWaitHandle shown)
    {
        this.show = show; this.shown = shown;
        Text = "Bancada";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Color.FromArgb(32, 39, 42);
        MinimumSize = new Size(480, 480);
        Controls.Add(web); Controls.Add(opening);
        StartPosition = FormStartPosition.Manual;
        FullScreen(true);
        Load += async delegate { await Start(); };
        FormClosing += delegate(object s, FormClosingEventArgs e) { Stop(e.CloseReason == CloseReason.WindowsShutDown ? 4000 : 30000); };
        web.KeyDown += Keys_Down; KeyPreview = true; KeyDown += Keys_Down;
    }

    void Keys_Down(object sender, KeyEventArgs e)
    {
        if (e.KeyCode != Keys.F11 || e.Handled) return;
        e.Handled = true;
        FullScreen(FormBorderStyle != FormBorderStyle.None);
    }
    void FullScreen(bool on)
    {
        var screen = Screen.FromControl(this);
        if (on)
        {
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = screen.Bounds;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            var area = screen.WorkingArea;
            Bounds = new Rectangle(area.X + area.Width / 12, area.Y + area.Height / 12, area.Width * 10 / 12, area.Height * 10 / 12);
            WindowState = FormWindowState.Maximized;
        }
    }

    async Task Start()
    {
        try
        {
            var folder = Path.GetDirectoryName(Application.ExecutablePath);
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Bancada", "interface");
            server = Process.Start(new ProcessStartInfo(Path.Combine(folder, "servidor.exe"), "--servir")
            {
                UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = folder, RedirectStandardInput = true
            });
            var preparing = CoreWebView2Environment.CreateAsync(null, data);
            if (!await ServerReady()) { if (!closing) Close(); return; } // o servidor ja explicou o motivo
            environment = await preparing;
            await web.EnsureCoreWebView2Async(environment);
            Configure(web.CoreWebView2);
            web.CoreWebView2.WebMessageReceived += OnMessage;
            web.CoreWebView2.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs e)
            {
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) web.Reload();
            };
            web.CoreWebView2.NavigationCompleted += delegate { web.Visible = true; opening.Visible = false; if (!closing) web.Focus(); };
            web.CoreWebView2.Navigate(Program.Url);
            listener = ThreadPool.RegisterWaitForSingleObject(show, delegate { try { BeginInvoke(new Action(ComeForward)); } catch (InvalidOperationException) { } }, null, -1, false);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show("Falta um componente do Windows, o WebView2. Vou abrir a p\u00e1gina da Microsoft para instal\u00e1-lo. Depois, abra o Bancada de novo.", "Bancada");
            Program.OpenOutside("https://developer.microsoft.com/microsoft-edge/webview2/consumer/");
            Close();
        }
        catch (Exception error)
        {
            if (closing) return;
            MessageBox.Show("N\u00e3o foi poss\u00edvel abrir o Bancada.\n\n" + error.Message, "Bancada");
            Close();
        }
    }
    async Task<bool> ServerReady()
    {
        for (var limit = DateTime.UtcNow.AddSeconds(90); DateTime.UtcNow < limit && !closing; await Task.Delay(150))
        {
            if (server.HasExited) return false;
            try
            {
                var request = WebRequest.CreateHttp(Program.Url.Replace("localhost", "127.0.0.1") + "/api/session");
                request.Proxy = null;
                using (await request.GetResponseAsync()) return !server.HasExited;
            }
            catch (WebException) { }
        }
        if (!closing) MessageBox.Show("O Bancada demorou demais para responder. Tente abrir de novo.", "Bancada");
        return false;
    }

    void Configure(CoreWebView2 core)
    {
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs e)
        {
            if (Program.IsOurs(e.Uri) || e.Uri == "about:blank") return;
            e.Cancel = true;
            Program.OpenOutside(e.Uri);
        };
        core.NewWindowRequested += OnNewWindow;
    }
    /// Fotos e a visao do cliente abrem em outra janela do programa, com o mesmo acesso.
    async void OnNewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        if (!Program.IsOurs(e.Uri)) { e.Handled = true; Program.OpenOutside(e.Uri); return; }
        var deferral = e.GetDeferral();
        try
        {
            var view = new WebView2 { Dock = DockStyle.Fill };
            var window = new Form { Text = "Bancada", Icon = Icon, StartPosition = FormStartPosition.CenterScreen, Size = new Size(Math.Min(1000, Width), Math.Min(900, Height)), ShowInTaskbar = false };
            window.Controls.Add(view);
            window.KeyPreview = true;
            KeyEventHandler escape = delegate(object s, KeyEventArgs k) { if (k.KeyCode == Keys.Escape) { k.Handled = true; window.Close(); } };
            window.KeyDown += escape; view.KeyDown += escape;
            window.FormClosed += delegate { view.Dispose(); };
            window.Show(this);
            await view.EnsureCoreWebView2Async(environment);
            Configure(view.CoreWebView2);
            e.NewWindow = view.CoreWebView2;
            e.Handled = true;
        }
        catch (Exception error) { if (!closing) MessageBox.Show(error.Message, "Bancada"); }
        finally { deferral.Complete(); }
    }

    void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!Program.IsOurs(e.Source)) return;
        switch (e.TryGetWebMessageAsString())
        {
            case "minimizar": WindowState = FormWindowState.Minimized; break;
            case "tela-cheia": FullScreen(FormBorderStyle != FormBorderStyle.None); break;
            case "fechar": BeginInvoke(new Action(Close)); break;
            case "escolher-pasta": BeginInvoke(new Action(ChooseFolder)); break;
        }
    }
    void ChooseFolder()
    {
        using (var dialog = new FolderBrowserDialog { Description = "Onde guardar a segunda c\u00f3pia do backup" })
            if (dialog.ShowDialog(this) == DialogResult.OK) web.CoreWebView2.PostWebMessageAsString("pasta:" + dialog.SelectedPath);
    }
    void ComeForward()
    {
        if (closing) return;
        if (WindowState == FormWindowState.Minimized) { WindowState = FormWindowState.Normal; if (FormBorderStyle == FormBorderStyle.None) FullScreen(true); else WindowState = FormWindowState.Maximized; }
        shown.Set();
        Activate();
        SetForegroundWindow(Handle);
    }

    /// Fechar a entrada avisa o servidor para fazer o ultimo backup e sair. Se este programa cair, ela fecha sozinha.
    void Stop(int wait)
    {
        if (closing) return;
        closing = true;
        if (listener != null) listener.Unregister(null);
        Hide();
        if (server == null) return;
        try
        {
            if (server.HasExited) return;
            server.StandardInput.Close();
            if (!server.WaitForExit(wait)) server.Kill();
        }
        catch (Exception) { }
    }
}
