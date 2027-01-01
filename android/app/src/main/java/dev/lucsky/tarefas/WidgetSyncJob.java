package dev.lucsky.tarefas;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

// Sincronização periódica do widget, com o app fechado. O Android só a executa quando há internet e pode
// atrasá-la para economizar bateria.
public class WidgetSyncJob extends JobService {
    private static final int JOB_ID = 4711;
    private static final long PERIOD_MS = 60L * 60L * 1000L; // 1 hora

    static void schedule(Context ctx) {
        JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        JobInfo cur = js.getPendingJob(JOB_ID);
        if (cur != null && cur.getIntervalMillis() == PERIOD_MS) return; // já agendada
        js.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(ctx, WidgetSyncJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(PERIOD_MS)
            .setPersisted(true) // continua depois de reiniciar o celular
            .build());
    }

    static void cancel(Context ctx) {
        JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js != null) js.cancel(JOB_ID);
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        final Context app = getApplicationContext();
        new Thread(new Runnable() {
            @Override public void run() {
                String status = WidgetSync.run(app);
                TarefasWidgetProvider.refresh(app);
                jobFinished(params, WidgetSync.FAILED.equals(status));
            }
        }, "widget-sync").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true; // interrompida: tenta de novo
    }
}
