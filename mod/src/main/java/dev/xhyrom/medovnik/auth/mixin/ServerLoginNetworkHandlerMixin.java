package dev.xhyrom.medovnik.auth.mixin;

import com.mojang.authlib.GameProfile;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.SocketAddress;
import net.minecraft.network.ClientConnection;
import net.minecraft.server.network.ServerLoginNetworkHandler;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import dev.xhyrom.medovnik.auth.CheckDecision;
import dev.xhyrom.medovnik.auth.MedovnikAuth;

@Mixin(ServerLoginNetworkHandler.class)
public abstract class ServerLoginNetworkHandlerMixin {
    @Shadow @Final private ClientConnection connection;

    @Shadow public abstract void disconnect(Text reason);

    @Inject(method = "sendSuccessPacket", at = @At("HEAD"), cancellable = true)
    private void medovnik$checkIp(GameProfile profile, CallbackInfo ci) {
        String ip = "";
        SocketAddress address = this.connection.getAddress();
        if (address instanceof InetSocketAddress inet) {
            InetAddress inetAddress = inet.getAddress();
            if (inetAddress != null) {
                ip = inetAddress.getHostAddress();
            } else if (inet.getHostString() != null) {
                ip = inet.getHostString();
            }
        }
        CheckDecision decision = MedovnikAuth.check(profile.getName(), ip);
        if (!decision.allow()) {
            this.disconnect(Text.literal(decision.message()));
            ci.cancel();
        }
    }
}
