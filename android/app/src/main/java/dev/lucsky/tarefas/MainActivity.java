package dev.lucsky.tarefas;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetBridgePlugin.class); // ponte JS -> widget
        super.onCreate(savedInstanceState);
    }
}
