package dev.lucsky.tarefas;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import org.json.JSONArray;
import org.json.JSONObject;

public class TarefasWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    static class Factory implements RemoteViewsFactory {
        private final Context ctx;
        private JSONArray items = new JSONArray();

        Factory(Context ctx) {
            this.ctx = ctx;
        }

        private void load() {
            try {
                String json = ctx.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
                    .getString(WidgetBridgePlugin.KEY_TASKS, "[]");
                items = new JSONArray(json);
            } catch (Exception e) {
                items = new JSONArray();
            }
        }

        @Override public void onCreate() { load(); }
        @Override public void onDataSetChanged() { load(); }
        @Override public void onDestroy() {}
        @Override public int getCount() { return items.length(); }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_item);
            try {
                JSONObject t = items.getJSONObject(position);
                rv.setTextViewText(R.id.item_title, t.optString("title", ""));
                String due = t.optString("due", "");
                rv.setTextViewText(R.id.item_due, due);
                rv.setViewVisibility(R.id.item_due, due.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
                String tone = t.optString("tone", "normal");
                // Atrasada: vermelho · hoje: azul · demais: cinza
                int dueColor = "overdue".equals(tone) ? 0xFFFF6B6B : "today".equals(tone) ? 0xFF7AA2FF : 0xFFA8B0BF;
                rv.setTextColor(R.id.item_due, dueColor);
                // faixa de prioridade: alta = vermelho, baixa = cinza, normal = azul
                String prio = t.optString("priority", "normal");
                int color = "alta".equals(prio) ? 0xFFFF6B6B : "baixa".equals(prio) ? 0xFF7A8294 : 0xFF6F8CFF;
                if (t.optBoolean("event", false)) color = 0xFFC9892B; // evento: faixa laranja
                rv.setInt(R.id.item_bar, "setBackgroundColor", color);
                // Espaço extra (pequeno) acima do primeiro item de cada bloco de prazo.
                float d = ctx.getResources().getDisplayMetrics().density;
                int top = Math.round((t.optBoolean("block", false) ? 11 : 5) * d);
                rv.setViewPadding(R.id.item_root, Math.round(14 * d), top, Math.round(14 * d), Math.round(5 * d));
                rv.setOnClickFillInIntent(R.id.item_root, new Intent());
            } catch (Exception ignored) {
            }
            return rv;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
