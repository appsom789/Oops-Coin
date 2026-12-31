package com.oopscoin.demo;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.util.Log;

import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.firebase.auth.AuthCredential;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GoogleAuthProvider;

import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final int REQUEST_FILE = 1;
    private static final int REQUEST_GOOGLE = 9001;
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private FirebaseAuth auth;
    private GoogleSignInClient googleClient;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        auth = FirebaseAuth.getInstance();

        GoogleSignInOptions options = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(getString(com.oopscoin.demo.R.string.default_web_client_id))
                .requestEmail()
                .build();
        googleClient = GoogleSignIn.getClient(this, options);
        Log.i("OopsGoogleAuth", "package=" + getPackageName() + ", webClientId=" + getString(com.oopscoin.demo.R.string.default_web_client_id));

        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setSupportZoom(false);
        web.addJavascriptInterface(new AuthBridge(), "AndroidAuth");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri uri = r.getUrl();
                if ("file".equals(uri.getScheme())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picker != null) picker.onReceiveValue(null);
                picker = cb;
                try { startActivityForResult(p.createIntent(), REQUEST_FILE); }
                catch (Exception e) { picker = null; return false; }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    private void authResult(boolean ok, String message, FirebaseUser user) {
        String email = user == null ? "" : user.getEmail();
        String name = user == null ? "" : user.getDisplayName();
        String js = "window.onNativeAuthResult && window.onNativeAuthResult("
                + ok + "," + JSONObject.quote(message == null ? "" : message) + ","
                + JSONObject.quote(email == null ? "" : email) + ","
                + JSONObject.quote(name == null ? "" : name) + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    private String safeMessage(Exception e) {
        String m = e == null ? "Authentication failed. Please try again." : e.getMessage();
        if (m == null || m.trim().isEmpty()) return "Authentication failed. Please try again.";
        return m.replace("Firebase:", "").trim();
    }

    private class AuthBridge {
        @JavascriptInterface public String getCurrentEmail() {
            FirebaseUser user = auth.getCurrentUser();
            return user == null || user.getEmail() == null ? "" : user.getEmail();
        }

        @JavascriptInterface public void login(String email, String password) {
            auth.signInWithEmailAndPassword(email.trim(), password)
                    .addOnCompleteListener(task -> authResult(task.isSuccessful(),
                            task.isSuccessful() ? "Login successful." : safeMessage(task.getException()),
                            task.isSuccessful() ? task.getResult().getUser() : null));
        }

        @JavascriptInterface public void createAccount(String email, String password) {
            auth.createUserWithEmailAndPassword(email.trim(), password)
                    .addOnCompleteListener(task -> authResult(task.isSuccessful(),
                            task.isSuccessful() ? "Account created successfully." : safeMessage(task.getException()),
                            task.isSuccessful() ? task.getResult().getUser() : null));
        }

        @JavascriptInterface public void resetPassword(String email) {
            auth.sendPasswordResetEmail(email.trim())
                    .addOnCompleteListener(task -> authResult(task.isSuccessful(),
                            task.isSuccessful() ? "Password reset email sent. Check your inbox." : safeMessage(task.getException()),
                            null));
        }

        @JavascriptInterface public void googleSignIn() {
            Log.i("OopsGoogleAuth", "Starting Google account chooser");
            runOnUiThread(() -> startActivityForResult(googleClient.getSignInIntent(), REQUEST_GOOGLE));
        }

        @JavascriptInterface public void logout() {
            auth.signOut();
            googleClient.signOut();
            runOnUiThread(() -> authResult(true, "Logged out.", null));
        }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQUEST_FILE && picker != null) {
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            picker = null;
            return;
        }
        if (req == REQUEST_GOOGLE) {
            try {
                GoogleSignInAccount account = GoogleSignIn.getSignedInAccountFromIntent(data)
                        .getResult(ApiException.class);
                AuthCredential credential = GoogleAuthProvider.getCredential(account.getIdToken(), null);
                auth.signInWithCredential(credential).addOnCompleteListener(task ->
                        authResult(task.isSuccessful(),
                                task.isSuccessful() ? "Google login successful." : safeMessage(task.getException()),
                                task.isSuccessful() ? task.getResult().getUser() : null));
            } catch (ApiException e) {
                Log.e("OopsGoogleAuth", "Google Sign-In ApiException status=" + e.getStatusCode(), e);
                authResult(false, "Google sign-in cancelled or failed: " + e.getStatusCode(), null);
            }
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("view&&view!='home'&&view!='login'?(back(),true):false",
                done -> { if (!"true".equals(done)) finish(); });
    }
}
