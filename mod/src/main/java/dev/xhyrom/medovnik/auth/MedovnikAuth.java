package dev.xhyrom.medovnik.auth;

import net.fabricmc.api.EnvType;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.text.Text;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class MedovnikAuth implements ModInitializer {
    private static final Logger LOGGER = LoggerFactory.getLogger("Medovnik Auth");

    private static volatile Config config;
    private static volatile CheckService checkService;

    @Override
    public void onInitialize() {
        if (FabricLoader.getInstance().getEnvironmentType() == EnvType.CLIENT) {
            // The client only uses the QR overlay mixin; the server config is for dedicated servers.
            LOGGER.info("Medovnik Auth client loaded (optional kick-screen QR helper).");
            return;
        }
        initialize();
    }

    private static void initialize() {
        Config loaded = Config.loadOrCreate(FabricLoader.getInstance().getConfigDir());
        config = loaded;
        checkService = new CheckService(loaded);
        LOGGER.info(
                "Medovnik Auth initialized: enabled={}, apiUrl={}, failOpen={}, timeoutMs={}",
                loaded.enabled,
                loaded.apiUrl,
                loaded.failOpen,
                loaded.timeoutMs);
        if (!loaded.enabled) {
            LOGGER.info("Medovnik Auth is disabled; players will not be checked.");
        }
    }

    public static CheckDecision check(String mcName, String ip) {
        // Client-side installs are only for the optional QR kick screen. Integrated servers
        // (singleplayer, LAN) must never be gated by Medovnik Auth just because the client jar is present.
        if (FabricLoader.getInstance().getEnvironmentType() != EnvType.SERVER) {
            return CheckDecision.allowed();
        }
        try {
            CheckService service = ensureService();
            CheckDecision decision = service.check(mcName, ip);
            if (decision.allow()) {
                LOGGER.info("ALLOW {} from {}", mcName, ip);
            } else {
                LOGGER.info("DENY {} from {}: {}", mcName, ip, decision.reason());
            }
            return decision;
        } catch (RuntimeException e) {
            Config current = config;
            LOGGER.error(
                    "Unexpected error while checking {} from {}: {}", mcName, ip, e.getClass().getSimpleName());
            if (current != null && current.failOpen) {
                return CheckDecision.allowed();
            }
            return CheckDecision.deny("unavailable", Messages.unavailable());
        }
    }

    /**
     * Full text shown on the disconnect screen: the denial message plus a QR code for
     * {@code <siteUrl>/app} when a real site URL is configured.
     */
    public static Text kickText(CheckDecision decision) {
        Config current = config;
        return KickText.build(
                decision.message(),
                current == null ? null : current.siteUrl,
                current == null ? Config.DEFAULT_QR_MODE : current.qrMode);
    }

    private static CheckService ensureService() {
        CheckService service = checkService;
        if (service == null) {
            synchronized (MedovnikAuth.class) {
                service = checkService;
                if (service == null) {
                    initialize();
                    service = checkService;
                }
            }
        }
        return service;
    }
}
