package com.smartsms.organizer.nativeplugins

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.WindowManager
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed Android Keystore AES-256-GCM key-value vault + BiometricPrompt + FLAG_SECURE wrapper.
 * Stores OAuth tokens, backup metadata keys, and lock prefs encrypted at rest.
 */
@CapacitorPlugin(name = "SecureStorage")
class SecureStoragePlugin : Plugin() {
    private val keyAlias = "smartsms_master_aes_key"
    private val prefsName = "smartsms_secure_vault"
    private val ivSize = 12
    private val tagBits = 128

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = keyStore.getKey(keyAlias, null) as? SecretKey
        if (existing != null) return existing

        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()

        val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        keyGen.init(spec)
        return keyGen.generateKey()
    }

    private fun encrypt(plaintext: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        val combined = ByteArray(iv.size + ciphertext.size)
        System.arraycopy(iv, 0, combined, 0, iv.size)
        System.arraycopy(ciphertext, 0, combined, iv.size, ciphertext.size)
        return Base64.encodeToString(combined, Base64.NO_WRAP)
    }

    private fun decrypt(encoded: String): String {
        val combined = Base64.decode(encoded, Base64.NO_WRAP)
        val iv = combined.copyOfRange(0, ivSize)
        val ciphertext = combined.copyOfRange(ivSize, combined.size)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(tagBits, iv))
        return String(cipher.doFinal(ciphertext), Charsets.UTF_8)
    }

    @PluginMethod
    fun set(call: PluginCall) {
        val key = call.getString("key")?.takeIf { it.isNotBlank() }
            ?: return call.reject("key is required", "INVALID_ARGUMENT")
        val value = call.getString("value") ?: return call.reject("value is required", "INVALID_ARGUMENT")
        try {
            val prefs = context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
            prefs.edit().putString(key, encrypt(value)).apply()
            call.resolve()
        } catch (e: Exception) {
            call.reject("Failed to store encrypted value", "PLATFORM_ERROR", e)
        }
    }

    @PluginMethod
    fun get(call: PluginCall) {
        val key = call.getString("key")?.takeIf { it.isNotBlank() }
            ?: return call.reject("key is required", "INVALID_ARGUMENT")
        try {
            val prefs = context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
            val raw = prefs.getString(key, null)
            val value = if (raw != null) decrypt(raw) else null
            call.resolve(JSObject().apply { put("value", value) })
        } catch (e: Exception) {
            call.reject("Failed to decrypt stored value", "PLATFORM_ERROR", e)
        }
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val key = call.getString("key")?.takeIf { it.isNotBlank() }
            ?: return call.reject("key is required", "INVALID_ARGUMENT")
        val prefs = context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        prefs.edit().remove(key).apply()
        call.resolve()
    }

    @PluginMethod
    fun has(call: PluginCall) {
        val key = call.getString("key")?.takeIf { it.isNotBlank() }
            ?: return call.reject("key is required", "INVALID_ARGUMENT")
        val prefs = context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        call.resolve(JSObject().apply { put("exists", prefs.contains(key)) })
    }

    @PluginMethod
    fun setScreenSecurity(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        val hostActivity = activity ?: return call.reject("Activity unavailable", "PLATFORM_ERROR")
        hostActivity.runOnUiThread {
            if (enabled) {
                hostActivity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            } else {
                hostActivity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            }
            call.resolve(JSObject().apply { put("enabled", enabled) })
        }
    }

    @PluginMethod
    fun isBiometricAvailable(call: PluginCall) {
        val manager = BiometricManager.from(context)
        val result = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
        val available = result == BiometricManager.BIOMETRIC_SUCCESS
        call.resolve(JSObject().apply {
            put("available", available)
            put("biometryType", if (available) "strong" else "none")
        })
    }

    @PluginMethod
    fun authenticateBiometric(call: PluginCall) {
        val title = call.getString("title") ?: "Unlock SmartSMS Organizer"
        val subtitle = call.getString("subtitle") ?: "Confirm your identity"
        val fragmentActivity = activity as? FragmentActivity
            ?: return call.reject("Biometric prompt requires FragmentActivity", "PLATFORM_ERROR")

        fragmentActivity.runOnUiThread {
            val executor = ContextCompat.getMainExecutor(fragmentActivity)
            val prompt = BiometricPrompt(
                fragmentActivity,
                executor,
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        call.resolve(JSObject().apply { put("authenticated", true) })
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        call.resolve(JSObject().apply { put("authenticated", false) })
                    }

                    override fun onAuthenticationFailed() {
                        // Prompt remains open for retry.
                    }
                }
            )
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setNegativeButtonText("Cancel")
                .build()
            prompt.authenticate(info)
        }
    }
}
