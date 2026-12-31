package it.saverio.outfit;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class OutfitWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            manager.updateAppWidget(id, build(context));
        }
    }

    public static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, OutfitWidgetProvider.class));
        for (int id : ids) {
            manager.updateAppWidget(id, build(context));
        }
    }

    private static int col(String s, int fallback) {
        try {
            return Color.parseColor(s);
        } catch (Exception e) {
            return fallback;
        }
    }

    private static RemoteViews build(Context context) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_outfit);
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        String oid = "";
        boolean found = false;
        boolean strip = false;
        try {
            String raw = context.getSharedPreferences("outfit_widget", Context.MODE_PRIVATE)
                .getString("data", null);
            if (raw != null) {
                JSONArray arr;
                if (raw.trim().startsWith("{")) {
                    JSONObject root = new JSONObject(raw);
                    arr = root.getJSONArray("days");
                    String th = root.optString("th", "dark");
                    String se = root.optString("se", "autunno");
                    int bg = context.getResources().getIdentifier(
                        "widget_bg_" + th + "_" + se, "drawable", context.getPackageName());
                    if (bg != 0) {
                        v.setInt(R.id.w_root, "setBackgroundResource", bg);
                    }
                    v.setTextColor(R.id.w_tag, col(root.optString("acc"), 0xFFD2A76A));
                    v.setTextColor(R.id.w_title, col(root.optString("tx"), 0xFFF1E8DA));
                    v.setTextColor(R.id.w_sub, col(root.optString("mut"), 0xFFA89A88));
                    v.setTextColor(R.id.w_lines, col(root.optString("tx"), 0xFFF1E8DA));
                } else {
                    arr = new JSONArray(raw);
                }
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.getJSONObject(i);
                    if (today.equals(o.optString("d"))) {
                        oid = o.optString("oid", "");
                        String tag = o.optString("tag", "");
                        if (!tag.isEmpty()) {
                            v.setTextViewText(R.id.w_tag, tag);
                        }
                        v.setTextViewText(R.id.w_title, o.optString("name", ""));
                        v.setTextViewText(R.id.w_sub, o.optString("sub", ""));
                        v.setTextViewText(R.id.w_lines, o.optString("lines", ""));
                        JSONArray c = o.optJSONArray("c");
                        if (c != null && c.length() > 0) {
                            int[] ids = {R.id.w_c1, R.id.w_c2, R.id.w_c3, R.id.w_c4};
                            for (int k = 0; k < ids.length; k++) {
                                if (k < c.length()) {
                                    v.setInt(ids[k], "setBackgroundColor", col(c.optString(k), 0xFF777777));
                                    v.setViewVisibility(ids[k], 0);
                                } else {
                                    v.setViewVisibility(ids[k], 8);
                                }
                            }
                            strip = true;
                        }
                        found = true;
                        break;
                    }
                }
            }
        } catch (Exception e) {
            found = false;
        }
        if (!found) {
            v.setTextViewText(R.id.w_title, "Apri l'app");
            v.setTextViewText(R.id.w_sub, "per vedere l'outfit di oggi");
            v.setTextViewText(R.id.w_lines, "");
        }
        v.setViewVisibility(R.id.w_strip, strip ? 0 : 8);
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra("outfit_widget_open", true);
        open.putExtra("oid", oid);
        open.putExtra("d", today);
        PendingIntent pi = PendingIntent.getActivity(context, 4711, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.w_root, pi);
        return v;
    }
}
