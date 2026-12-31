# Build from source

Check out the release tag matching your package. Use .NET SDK 10.

```sh
dotnet build JellyTok.csproj -c Release -p:RestoreLockedMode=true -p:DebugType=None -p:DebugSymbols=false
```

Output: `bin/Release/net10.0/JellyTok.dll`. The assembly and API identifiers are retained for compatibility. The JavaScript and CSS are embedded in the assembly.

License: [GPL-3.0-only](LICENSE).

Earlier packages named `JellyTok` use the same release tags: for example, `JellyTok` 0.4.2 corresponds to `v0.4.2`.
