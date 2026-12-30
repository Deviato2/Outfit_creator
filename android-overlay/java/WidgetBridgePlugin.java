package it.saverio.outfit;

import android.content.Context;
import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("json mancante");
            return;
        }
        Context ctx = getContext();
        ctx.getSharedPreferences("outfit_widget", Context.MODE_PRIVATE)
            .edit().putString("data", json).apply();
        OutfitWidgetProvider.refreshAll(ctx);
        call.resolve();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null || !intent.hasExtra("outfit_widget_open")) return;
        JSObject ev = new JSObject();
        ev.put("oid", intent.getStringExtra("oid"));
        ev.put("d", intent.getStringExtra("d"));
        intent.removeExtra("outfit_widget_open");
        notifyListeners("widgetOpened", ev, true);
    }
}
