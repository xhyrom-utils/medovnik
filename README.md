<h1 align="center">
  <img src=".github/medovnik.png" alt="Medovník thumbnail" width="400">
</h1>

**Medovník** is a private Minecraft server access system for our friends: Discord sign-in, automatic IP verification and a Fabric 1.21.1 mod with QR verification.

## Development

```bash
bun install
bun run dev        # local site on http://localhost:8787
bun run test       # www + mod tests
bun run build      # site bundle + mod jar
```

Copy `www/.dev.vars.example` to `www/.dev.vars` and fill in the Discord credentials and secrets before running locally. The mod jar is built to `mod/build/libs/medovnik-auth-1.0.0.jar`. See [`www/DEPLOY.md`](www/DEPLOY.md) for deployment.

## License

Medovník is licensed under the [Apache-2.0 License](LICENSE). © Jozef Steinhübl
