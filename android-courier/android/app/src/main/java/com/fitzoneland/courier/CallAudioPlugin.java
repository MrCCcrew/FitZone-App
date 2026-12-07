package com.fitzoneland.courier;

import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.List;

/**
 * Loudspeaker / earpiece for in-app calls with the office (the call itself is WebRTC in the web page).
 * Used from the page as window.Capacitor.Plugins.CallAudio:
 *   setSpeaker({ on: true | false }) → { on, ok }   ·   reset() → back to normal sound after the call.
 * Needs MODIFY_AUDIO_SETTINGS (already in the manifest).
 */
@CapacitorPlugin(name = "CallAudio")
public class CallAudioPlugin extends Plugin {

    private AudioManager audio() {
        return (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    @PluginMethod
    public void setSpeaker(PluginCall call) {
        Boolean onValue = call.getBoolean("on", false);
        boolean on = onValue != null && onValue;
        AudioManager am = audio();
        if (am == null) {
            call.reject("NO_AUDIO_MANAGER");
            return;
        }
        boolean ok;
        try {
            am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            ok = route(am, on);
        } catch (Exception e) {
            call.reject("SPEAKER_FAILED", e);
            return;
        }
        JSObject result = new JSObject();
        result.put("on", on);
        result.put("ok", ok);
        call.resolve(result);
    }

    @PluginMethod
    public void reset(PluginCall call) {
        AudioManager am = audio();
        if (am != null) {
            try {
                if (Build.VERSION.SDK_INT >= 31) {
                    am.clearCommunicationDevice();
                } else {
                    legacySpeaker(am, false);
                }
                am.setMode(AudioManager.MODE_NORMAL);
            } catch (Exception ignored) {
                // nothing to undo
            }
        }
        call.resolve();
    }

    private boolean route(AudioManager am, boolean speaker) {
        if (Build.VERSION.SDK_INT >= 31) {
            int wanted = speaker ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
            List<AudioDeviceInfo> devices = am.getAvailableCommunicationDevices();
            for (AudioDeviceInfo device : devices) {
                if (device.getType() == wanted) {
                    return am.setCommunicationDevice(device);
                }
            }
            if (!speaker) {
                // No earpiece (tablet): let the system choose.
                am.clearCommunicationDevice();
                return true;
            }
            return false;
        }
        legacySpeaker(am, speaker);
        return true;
    }

    @SuppressWarnings("deprecation")
    private void legacySpeaker(AudioManager am, boolean on) {
        am.setSpeakerphoneOn(on);
    }
}
