package com.smartsms.organizer.nativeplugins

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.smartsms.organizer.nativeplugins.core.SmsEventBuffer
import org.json.JSONObject
import java.lang.ref.WeakReference

@CapacitorPlugin(name = "SmsReceiver")
class SmsReceiverPlugin : Plugin() {
    @Volatile
    private var listening = false

    override fun load() {
        super.load()
        instanceRef = WeakReference(this)
    }

    override fun handleOnDestroy() {
        listening = false
        if (instanceRef?.get() === this) {
            instanceRef = null
        }
        super.handleOnDestroy()
    }

    @PluginMethod
    fun startListening(call: PluginCall) {
        listening = true
        call.resolve()
    }

    @PluginMethod
    fun stopListening(call: PluginCall) {
        listening = false
        call.resolve()
    }

    @PluginMethod
    fun drainPendingEvents(call: PluginCall) {
        val raw = SmsEventBuffer.drainAll(context)
        val events = JSArray()
        for (i in 0 until raw.length()) {
            val obj = raw.optJSONObject(i) ?: continue
            events.put(JSObject.fromJSONObject(obj))
        }
        call.resolve(JSObject().apply { put("events", events) })
    }

    private fun emitIncoming(json: JSONObject): Boolean {
        if (!listening) return false
        notifyListeners("smsReceived", JSObject.fromJSONObject(json))
        return true
    }

    companion object {
        @Volatile
        private var instanceRef: WeakReference<SmsReceiverPlugin>? = null

        fun dispatchIncoming(event: JSONObject): Boolean {
            val plugin = instanceRef?.get() ?: return false
            return plugin.emitIncoming(event)
        }
    }
}
