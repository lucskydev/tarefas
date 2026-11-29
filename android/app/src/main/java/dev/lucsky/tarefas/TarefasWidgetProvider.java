package dev.lucsky.tarefas;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import org.json.JSONArray;

public class TarefasWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        updateAll(context, mgr, ids);
    }

    static int countTasks(Context ctx) {
        try {
            String json = ctx.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
                .getString(WidgetBridgePlugin.KEY_TASKS, "[]");
            return new JSONArray(json).length();
        } catch (Exception e) {
            return 0;
        }
    }

    static void updateAll(Context ctx, AppWidgetManager mgr, int[] ids) {
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, flags);

        for (int id : ids) {
            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_tarefas);
            Intent svc = new Intent(ctx, TarefasWidgetService.class);
            svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            svc.setData(android.net.Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
            rv.setRemoteAdapter(R.id.widget_list, svc);
            rv.setEmptyView(R.id.widget_list, R.id.widget_empty);
            rv.setTextViewText(R.id.widget_count, String.valueOf(countTasks(ctx)));
            rv.setOnClickPendingIntent(R.id.widget_header, pi);
            rv.setOnClickPendingIntent(R.id.widget_empty, pi);
            rv.setPendingIntentTemplate(R.id.widget_list, pi);
            mgr.updateAppWidget(id, rv);
        }
    }
}
