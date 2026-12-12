package dev.lucsky.tarefas;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

public class TarefasWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
        updateAll(context, mgr, ids);
        scheduleAlarms(context);
    }

    static final String ACTION_REFRESH = "dev.lucsky.tarefas.WIDGET_REFRESH";

    static int countTasks(Context ctx) {
        return WidgetData.build(ctx).size();
    }

    // Redesenha o widget com a data de agora (chamado por alarmes e pelo sistema, sem abrir o app).
    static void refresh(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new android.content.ComponentName(ctx, TarefasWidgetProvider.class));
        if (ids.length > 0) {
            mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
            updateAll(ctx, mgr, ids);
        }
        scheduleAlarms(ctx);
    }

    // Alarme da virada do dia (00:05) e alarme a cada 4 horas. Inexatos: não exigem permissão especial.
    static void scheduleAlarms(Context ctx) {
        android.app.AlarmManager am = (android.app.AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent i = new Intent(ctx, TarefasWidgetProvider.class).setAction(ACTION_REFRESH);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 1, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        java.util.Calendar c = java.util.Calendar.getInstance();
        long now = c.getTimeInMillis();
        c.add(java.util.Calendar.DAY_OF_MONTH, 1);
        c.set(java.util.Calendar.HOUR_OF_DAY, 0);
        c.set(java.util.Calendar.MINUTE, 5);
        c.set(java.util.Calendar.SECOND, 0);
        long midnight = c.getTimeInMillis();
        long next = Math.min(midnight, now + 4L * 3600_000L);
        am.set(android.app.AlarmManager.RTC, next, pi);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String a = intent.getAction();
        if (ACTION_REFRESH.equals(a) || Intent.ACTION_DATE_CHANGED.equals(a) || Intent.ACTION_TIME_CHANGED.equals(a)
            || Intent.ACTION_TIMEZONE_CHANGED.equals(a) || Intent.ACTION_BOOT_COMPLETED.equals(a)) {
            refresh(context);
        }
    }

    @Override
    public void onEnabled(Context context) {
        scheduleAlarms(context);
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
            // Botão de sincronizar: redesenha na hora e abre o app (único lugar que roda a sincronização) para enviar/receber dados.
            Intent sync = new Intent(ctx, MainActivity.class);
            sync.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            sync.putExtra("widget_sync", true);
            PendingIntent syncPi = PendingIntent.getActivity(ctx, 2, sync, flags);
            rv.setOnClickPendingIntent(R.id.widget_refresh, syncPi);
            rv.setOnClickPendingIntent(R.id.widget_empty, pi);
            rv.setPendingIntentTemplate(R.id.widget_list, pi);
            mgr.updateAppWidget(id, rv);
        }
    }
}
