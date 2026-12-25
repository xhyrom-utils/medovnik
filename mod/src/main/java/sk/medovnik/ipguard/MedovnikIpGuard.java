package sk.medovnik.ipguard;

import net.fabricmc.api.ModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class MedovnikIpGuard implements ModInitializer {
    private static final Logger LOGGER = LoggerFactory.getLogger("Medovnik IP Guard");

    private static volatile Config config;
    private static volatile CheckService checkService;

    @Override
    public void onInitialize() {
        initialize();
    }

    private static void initialize() {
        Config loaded = Config.loadOrCreate(FabricLoader.getInstance().getConfigDir());
        config = loaded;
        checkService = new CheckService(loaded);
        LOGGER.info(
                "Medovník IP Guard initialized: enabled={}, apiUrl={}, failOpen={}, timeoutMs={}",
                loaded.enabled,
                loaded.apiUrl,
                loaded.failOpen,
                loaded.timeoutMs);
        if (!loaded.enabled) {
            LOGGER.info("Medovník IP Guard is disabled; players will not be checked.");
        }
    }

    public static CheckDecision check(String mcName, String ip) {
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

    private static CheckService ensureService() {
        CheckService service = checkService;
        if (service == null) {
            synchronized (MedovnikIpGuard.class) {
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
