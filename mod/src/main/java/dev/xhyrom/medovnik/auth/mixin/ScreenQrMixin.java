package dev.xhyrom.medovnik.auth.mixin;

import dev.xhyrom.medovnik.auth.ClientKickScreen;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.DisconnectedScreen;
import net.minecraft.client.gui.screen.Screen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * After the vanilla screen has rendered its background and widgets, draw the custom Medovník
 * content on DisconnectedScreen instances that carry the client marker.
 */
@Mixin(Screen.class)
public abstract class ScreenQrMixin {
    @Shadow public int width;

    @Shadow public int height;

    @Shadow protected TextRenderer textRenderer;

    @Inject(method = "render", at = @At("TAIL"))
    private void medovnik$renderKickScreen(
            DrawContext context, int mouseX, int mouseY, float delta, CallbackInfo ci) {
        if (!((Object) this instanceof DisconnectedScreen)) {
            return;
        }
        String reason = ((DisconnectedScreenAccessor) this).medovnik$info().reason().getString();
        ClientKickScreen.render(context, this.textRenderer, this.width, this.height, reason);
    }
}
