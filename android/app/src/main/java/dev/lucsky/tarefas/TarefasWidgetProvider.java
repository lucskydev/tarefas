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
    static final String ACTION_SYNC = "dev.lucsky.tarefas.WIDGET_SYNC";

    static android.content.SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE);
    }

    static void markSynced(Context ctx) {
        prefs(ctx).edit().putLong("last_sync", System.currentTimeMillis()).putBoolean("syncing", false).apply();
    }

    static String lastSyncText(Context ctx) {
        long t = prefs(ctx).getLong("last_sync", 0);
        if (t == 0) return "";
        java.util.Date d = new java.util.Date(t);
        java.util.Calendar a = java.util.Calendar.getInstance(), b = java.util.Calendar.getInstance();
        b.setTime(d);
        boolean today = a.get(java.util.Calendar.YEAR) == b.get(java.util.Calendar.YEAR)
            && a.get(java.util.Calendar.DAY_OF_YEAR) == b.get(java.util.Calendar.DAY_OF_YEAR);
        return new java.text.SimpleDateFormat(today ? "HH:mm" : "dd/MM HH:mm", java.util.Locale.getDefault()).format(d);
    }

    static int countTasks(Context ctx) {
        return WidgetData.build(ctx).size();
    }

    // Redesenha o widget com a data de agora (chamado por alarmes e pelo sistema, sem abrir o app).
    static void refresh(Context ctx) {
        markSynced(ctx);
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
        if (ACTION_SYNC.equals(a)) {
            // Mostra "sincronizando" (botão laranja), atualiza os dados e confirma com a hora.
            final android.content.BroadcastReceiver.PendingResult pr = goAsync();
            final Context app = context.getApplicationContext();
            prefs(app).edit().putBoolean("syncing", true).apply();
            AppWidgetManager mgr = AppWidgetManager.getInstance(app);
            updateAll(app, mgr, mgr.getAppWidgetIds(new android.content.ComponentName(app, TarefasWidgetProvider.class)));
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(new Runnable() {
                @Override public void run() {
                    try { refresh(app); } finally { pr.finish(); }
                }
            }, 1500);
            return;
        }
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
            // Botão de atualizar: não abre o app; redesenha o widget na hora (e agenda o próximo alarme).
            Intent ref = new Intent(ctx, TarefasWidgetProvider.class).setAction(ACTION_SYNC);
            PendingIntent refPi = PendingIntent.getBroadcast(ctx, 3, ref, flags);
            rv.setOnClickPendingIntent(R.id.widget_refresh, refPi);
            boolean syncing = prefs(ctx).getBoolean("syncing", false);
            rv.setTextColor(R.id.widget_refresh, syncing ? 0xFFFFB454 : 0xFFFFFFFF);
            rv.setTextViewText(R.id.widget_last, syncing ? "sincronizando…" : lastSyncText(ctx));
            rv.setOnClickPendingIntent(R.id.widget_empty, pi);
            rv.setPendingIntentTemplate(R.id.widget_list, pi);
            mgr.updateAppWidget(id, rv);
        }
    }
}
