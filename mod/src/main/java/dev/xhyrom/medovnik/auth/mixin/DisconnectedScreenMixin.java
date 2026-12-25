package dev.xhyrom.medovnik.auth.mixin;

import dev.xhyrom.medovnik.auth.ClientKickScreen;
import net.minecraft.client.gui.screen.DisconnectedScreen;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.network.DisconnectionInfo;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * For Medovník kick screens (marked by the server), replaces the vanilla centered grid with our own
 * layout: only the "Back to Server List" button is a vanilla widget; the branded header, message
 * and QR card are drawn by {@link ClientKickScreen}. All other disconnect screens are untouched.
 */
@Mixin(DisconnectedScreen.class)
public abstract class DisconnectedScreenMixin extends Screen {
    @Shadow @Final private DisconnectionInfo info;

    @Shadow @Final private Screen parent;

    protected DisconnectedScreenMixin(Text title) {
        super(title);
    }

    @Inject(method = "init", at = @At("HEAD"), cancellable = true)
    private void medovnik$init(CallbackInfo ci) {
        if (!ClientKickScreen.handles(this.info.reason().getString())) {
            return;
        }
        this.clearChildren();
        int buttonWidth = Math.min(200, Math.max(120, this.width - 40));
        this.addDrawableChild(ButtonWidget.builder(Text.literal("Back to Server List"), button -> {
                    if (this.client != null) {
                        this.client.setScreen(this.parent != null ? this.parent : new TitleScreen());
                    }
                })
                .dimensions(this.width / 2 - buttonWidth / 2, this.height - 28, buttonWidth, 20)
                .build());
        ci.cancel();
    }
}
