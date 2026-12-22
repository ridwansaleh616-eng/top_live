package id.toplive.app;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.View;
import android.os.Build;
import android.graphics.Color;
import android.view.WindowInsets;

public class MainActivity extends Activity {
 private WebView web;
 @Override public void onCreate(Bundle state) {
  super.onCreate(state);
  getWindow().setStatusBarColor(Color.BLACK);
  getWindow().setNavigationBarColor(Color.BLACK);
  web=new WebView(this);
  setContentView(web);
  if(Build.VERSION.SDK_INT>=30){
   web.setOnApplyWindowInsetsListener((v,insets)->{
    android.graphics.Insets bars=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
    if(Build.VERSION.SDK_INT>=35) v.setPadding(bars.left,bars.top,bars.right,bars.bottom);
    return insets;
   });
   web.requestApplyInsets();
  }
  WebSettings settings=web.getSettings();
  settings.setJavaScriptEnabled(true);
  settings.setDomStorageEnabled(true);
  settings.setAllowFileAccess(false);
  settings.setAllowContentAccess(false);
  settings.setMediaPlaybackRequiresUserGesture(false);
  web.setWebViewClient(new WebViewClient());
  web.setWebChromeClient(new WebChromeClient(){
   @Override public void onPermissionRequest(PermissionRequest request) {
    // Camera preview is optional. Do not auto-grant sensitive permissions.
    runOnUiThread(() -> request.deny());
   }
  });
  web.loadUrl("file:///android_asset/index.html");
 }
 @Override public void onBackPressed(){ if(web.canGoBack()) web.goBack(); else super.onBackPressed(); }
 @Override protected void onDestroy(){web.destroy();super.onDestroy();}
}
