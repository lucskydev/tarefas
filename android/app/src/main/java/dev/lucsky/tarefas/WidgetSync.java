package dev.lucsky.tarefas;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONArray;

// Busca as tarefas no Supabase SEM abrir o app (função SQL tsk_widget_tarefas), com a chave só de leitura
// que o app criou para este aparelho. Chamar sempre fora da thread principal.
final class WidgetSync {
    static final String OK = "ok";
    static final String FAILED = "falhou"; // sem conexão ou erro do servidor: mantém a lista anterior
    static final String OPEN_APP = "abrir"; // sem chave, ou há alterações que só o app pode enviar

    static String run(Context ctx) {
        SharedPreferences p = TarefasWidgetProvider.prefs(ctx);
        String url = p.getString("sync_url", ""), key = p.getString("sync_key", ""), token = p.getString("sync_token", "");
        if (url.isEmpty() || token.isEmpty()) return finish(p, OPEN_APP);
        if (p.getInt("pending", 0) > 0) return finish(p, OPEN_APP);
        long rev = p.getLong("rev", 0);
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url + "/rest/v1/rpc/tsk_widget_tarefas").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(4000);
            c.setReadTimeout(4000);
            c.setDoOutput(true);
            c.setUseCaches(false);
            c.setRequestProperty("apikey", key);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = c.getOutputStream()) {
                o.write(("{\"p_token\":\"" + token + "\"}").getBytes("UTF-8"));
            }
            if (c.getResponseCode() != 200) return finish(p, FAILED);
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] b = new byte[8192];
                for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n);
            }
            String json = buf.toString("UTF-8").trim();
            if (json.equals("null")) { // chave revogada: o app cria outra quando for aberto
                p.edit().remove("sync_token").apply();
                return finish(p, OPEN_APP);
            }
            new JSONArray(json); // valida antes de trocar a lista
            // O app mandou algo mais novo (ou saiu da conta) enquanto a busca corria: vale o do app.
            if (p.getLong("rev", 0) != rev) return finish(p, OK);
            p.edit().putString(WidgetBridgePlugin.KEY_TASKS, json).putLong("last_sync", System.currentTimeMillis()).apply();
            return finish(p, OK);
        } catch (Exception e) {
            return finish(p, FAILED);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String finish(SharedPreferences p, String status) {
        p.edit().putString("sync_status", status).putLong("syncing_since", 0).apply();
        return status;
    }
}
