package dev.lucsky.tarefas;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;

// Abrir / salvar / compartilhar arquivos (fotos, PDFs, áudios) no Android.
// O JS grava o arquivo na pasta de cache do app e passa o caminho relativo aqui.
@CapacitorPlugin(name = "FileBridge")
public class FileBridgePlugin extends Plugin {

    private File cacheFile(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.contains("..")) return null;
        File f = new File(getContext().getCacheDir(), path);
        return f.exists() ? f : null;
    }

    private Uri uriFor(File f) {
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
    }

    private void launch(PluginCall call, Intent inner, String title) {
        try {
            Intent chooser = Intent.createChooser(inner, title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve(new JSObject());
        } catch (ActivityNotFoundException e) {
            call.reject("Nenhum aplicativo encontrado para abrir este tipo de arquivo.");
        } catch (Exception e) {
            call.reject("Não foi possível abrir o arquivo: " + e.getMessage());
        }
    }

    @PluginMethod
    public void viewFile(PluginCall call) {
        File f = cacheFile(call);
        if (f == null) { call.reject("Arquivo não encontrado."); return; }
        Uri uri = uriFor(f);
        Intent view = new Intent(Intent.ACTION_VIEW);
        view.setDataAndType(uri, call.getString("mime", "*/*"));
        view.setClipData(ClipData.newRawUri("", uri));
        view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        launch(call, view, "Abrir com");
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        File f = cacheFile(call);
        if (f == null) { call.reject("Arquivo não encontrado."); return; }
        Uri uri = uriFor(f);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType(call.getString("mime", "*/*"));
        send.putExtra(Intent.EXTRA_STREAM, uri);
        send.setClipData(ClipData.newRawUri("", uri));
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        launch(call, send, "Compartilhar");
    }

    // Salva em Downloads/Tarefas (Android 10+). Em versões antigas, abre o compartilhamento.
    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        File f = cacheFile(call);
        if (f == null) { call.reject("Arquivo não encontrado."); return; }
        String name = call.getString("name", f.getName());
        String mime = call.getString("mime", "application/octet-stream");
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            shareFile(call);
            return;
        }
        try {
            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/Tarefas");
            Uri target = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (target == null) throw new Exception("o Android recusou criar o arquivo");
            try (InputStream in = new FileInputStream(f); OutputStream out = resolver.openOutputStream(target)) {
                if (out == null) throw new Exception("não foi possível gravar");
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            JSObject ret = new JSObject();
            ret.put("location", "Download/Tarefas");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Não foi possível salvar: " + e.getMessage());
        }
    }
}
