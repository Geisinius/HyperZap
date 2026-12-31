using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace JellyTok;

[ApiController]
[Route("JellyTok")]
public sealed class AssetController : ControllerBase
{
    public static string Version => typeof(AssetController).Assembly.GetName().Version!.ToString();

    // Only public static code is served here; library access uses Jellyfin's authenticated user API.
    [AllowAnonymous]
    [HttpGet("client.js")]
    public IActionResult Client() => Asset("client.js", "text/javascript; charset=utf-8");

    [AllowAnonymous]
    [HttpGet("style.css")]
    public IActionResult Style() => Asset("style.css", "text/css; charset=utf-8");

    private IActionResult Asset(string name, string contentType)
    {
        var stream = typeof(AssetController).Assembly.GetManifestResourceStream("JellyTok.Assets." + name);
        if (stream == null) return NotFound();
        Response.Headers.CacheControl = "public, max-age=3600";
        Response.Headers.XContentTypeOptions = "nosniff";
        return File(stream, contentType);
    }
}
