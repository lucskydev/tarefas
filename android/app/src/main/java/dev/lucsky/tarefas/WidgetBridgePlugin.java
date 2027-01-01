package dev.lucsky.tarefas;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// O app (JS) manda a lista de tarefas pendentes; o widget a lê daqui, mesmo sem internet.
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {
    static final String PREFS = "tarefas_widget";
    static final String KEY_TASKS = "tasks_json";

    @PluginMethod
    public void setTasks(PluginCall call) {
        String json = call.getString("json", "[]");
        Context ctx = getContext();
        int pending = call.getInt("pending", 0);
        android.content.SharedPreferences p = TarefasWidgetProvider.prefs(ctx);
        android.content.SharedPreferences.Editor e = p.edit()
            .putString(KEY_TASKS, json)
            .putInt("pending", pending) // alterações do app ainda não enviadas ao servidor
            .putLong("rev", p.getLong("rev", 0) + 1);
        if (Boolean.TRUE.equals(call.getBoolean("synced", false)))
            e.putLong("last_sync", System.currentTimeMillis()).putString("sync_status", WidgetSync.OK);
        e.apply();

        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, TarefasWidgetProvider.class));
        if (ids.length > 0) {
            mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
            TarefasWidgetProvider.updateAll(ctx, mgr, ids);
            WidgetSyncJob.schedule(ctx);
        }
        call.resolve(new JSObject());
    }

    // Chave só de leitura com que o widget busca as tarefas sozinho (ver WidgetSync).
    @PluginMethod
    public void getSync(PluginCall call) {
        JSObject r = new JSObject();
        r.put("token", TarefasWidgetProvider.prefs(getContext()).getString("sync_token", ""));
        call.resolve(r);
    }

    @PluginMethod
    public void setSync(PluginCall call) {
        android.content.SharedPreferences p = TarefasWidgetProvider.prefs(getContext());
        android.content.SharedPreferences.Editor e = p.edit()
            .putString("sync_url", call.getString("url", ""))
            .putString("sync_key", call.getString("key", ""))
            .putString("sync_token", call.getString("token", ""))
            .putString("sync_status", WidgetSync.OK)
            .putLong("rev", p.getLong("rev", 0) + 1);
        if (call.getString("token", "").isEmpty()) e.remove("last_sync");
        e.apply();
        call.resolve(new JSObject());
    }
}
