package com.fitzoneland.courier;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugin (loudspeaker during calls) must be registered before the bridge starts.
        registerPlugin(CallAudioPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
