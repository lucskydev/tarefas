package dev.lucsky.tarefas;

import android.content.Context;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

// Monta a lista exibida no widget A PARTIR DOS DADOS BRUTOS guardados pelo app (datas, não textos prontos),
// calculando "Hoje/Amanhã/Atrasada" e os blocos no momento em que o widget é desenhado.
// Assim o widget fica correto na virada do dia mesmo sem abrir o aplicativo.
final class WidgetData {
    static final int MAX_ITEMS = 40;

    static final class Item {
        String title, priority, due, tone;
        boolean event, block;
        int diff = Integer.MAX_VALUE; // dias até a data (Integer.MAX_VALUE = sem data)
    }

    private static long utcDay(int y, int m, int d) {
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        c.clear();
        c.set(y, m, d);
        return c.getTimeInMillis() / 86_400_000L;
    }

    static List<Item> build(Context ctx) {
        List<Item> out = new ArrayList<>();
        try {
            String json = ctx.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
                .getString(WidgetBridgePlugin.KEY_TASKS, "[]");
            JSONArray arr = new JSONArray(json);
            Calendar now = Calendar.getInstance();
            long today = utcDay(now.get(Calendar.YEAR), now.get(Calendar.MONTH), now.get(Calendar.DAY_OF_MONTH));
            List<Item> all = new ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                Item it = new Item();
                it.title = o.optString("title", "");
                it.priority = o.optString("priority", "normal");
                it.event = o.optBoolean("event", false);
                boolean timed = o.has("ms"); // com hora: instante real, no fuso do celular
                boolean hasDate = timed || o.has("y");
                String rec = o.optString("rec", "");
                String prefix = rec.isEmpty() ? "" : "🔁 ";
                if (hasDate) {
                    int y, m, d, hh = o.optInt("hh", -1), mm = o.optInt("mm", 0);
                    if (timed) {
                        Calendar c = Calendar.getInstance();
                        c.setTimeInMillis(o.getLong("ms"));
                        y = c.get(Calendar.YEAR);
                        m = c.get(Calendar.MONTH);
                        d = c.get(Calendar.DAY_OF_MONTH);
                        hh = c.get(Calendar.HOUR_OF_DAY);
                        mm = c.get(Calendar.MINUTE);
                    } else {
                        y = o.getInt("y");
                        m = o.getInt("m");
                        d = o.getInt("d");
                    }
                    it.diff = (int) (utcDay(y, m, d) - today);
                    if (it.event ? (it.diff < 0 || it.diff > 2) : it.diff > 2) continue;
                    String label = it.diff == -1 ? "Ontem" : it.diff == 0 ? "Hoje" : it.diff == 1 ? "Amanhã"
                        : String.format(Locale.US, "%02d/%02d/%02d", d, m + 1, y % 100);
                    if (hh >= 0) label += String.format(Locale.US, ", %02d:%02d", hh, mm);
                    it.due = prefix + label;
                    it.tone = it.event ? "normal" : it.diff < 0 ? "overdue" : it.diff == 0 ? "today" : "normal";
                } else {
                    if (it.event) continue;
                    it.due = rec.isEmpty() ? "" : "🔁";
                    it.tone = "normal";
                }
                all.add(it);
            }
            // estável: mantém a ordem recebida (hora, prioridade, criação) dentro do mesmo dia; evento antes de tarefa
            Collections.sort(all, new Comparator<Item>() {
                @Override public int compare(Item a, Item b) {
                    if (a.diff != b.diff) return a.diff < b.diff ? -1 : 1;
                    return (b.event ? 1 : 0) - (a.event ? 1 : 0);
                }
            });
            for (int i = 0; i < all.size() && i < MAX_ITEMS; i++) {
                Item it = all.get(i);
                it.block = i > 0 && group(all.get(i - 1)) != group(it);
                out.add(it);
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private static int group(Item it) {
        return it.diff == Integer.MAX_VALUE ? 4 : it.diff < 0 ? 0 : it.diff == 0 ? 1 : it.diff == 1 ? 2 : 3;
    }
}
