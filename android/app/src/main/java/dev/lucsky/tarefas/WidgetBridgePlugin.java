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
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_TASKS, json).apply();

        TarefasWidgetProvider.markSynced(ctx);
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, TarefasWidgetProvider.class));
        if (ids.length > 0) {
            mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
            TarefasWidgetProvider.updateAll(ctx, mgr, ids);
        }
        call.resolve(new JSObject());
    }
}
