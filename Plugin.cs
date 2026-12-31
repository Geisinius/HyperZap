using MediaBrowser.Common.Plugins;

namespace JellyTok;

public sealed class Plugin : BasePlugin
{
    public Plugin()
    {
        var assembly = typeof(Plugin).Assembly;
        SetAttributes(assembly.Location, Path.GetDirectoryName(assembly.Location)!, assembly.GetName().Version!);
    }

    public static readonly Guid PluginId = new("7845828c-89e5-4b24-a21e-320b794831ec");
    public override Guid Id => PluginId;
    public override string Name => "HyperZap";
    public override string Description => "Per Scrollen zwischen vorgeladenen Filmen und Folgen wechseln.";
}
