package id.toplive.app;

import android.Manifest;
import android.app.Activity;
import android.os.Bundle;
import android.os.Build;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.util.*;

public class MainActivity extends Activity {
    static final String ORIGIN="https://toplive.local";
    private WebView web;
    private PermissionRequest pending;
    private static final int MEDIA_CODE=51, LOCATION_CODE=52;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.BLACK);
        web=new WebView(this);
        setContentView(web);
        if(Build.VERSION.SDK_INT>=35){
            web.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets bars=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                v.setPadding(bars.left,bars.top,bars.right,bars.bottom);
                return insets;
            });
            web.requestApplyInsets();
        }
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,true);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){
                return !trusted(req.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req){
                Uri u=req.getUrl();
                if(trusted(u)){
                    String path=u.getPath();
                    if("/".equals(path)||"/index.html".equals(path)||"/app.js".equals(path)||"/app.css".equals(path)||"/cloud.js".equals(path)||"/auth.js".equals(path)||"/extras.js".equals(path)){
                        try {
                            String file="/".equals(path)?"index.html":path.substring(1);
                            String mime=file.endsWith(".js")?"application/javascript":file.endsWith(".css")?"text/css":"text/html";
                            return new WebResourceResponse(mime,"UTF-8",getAssets().open(file));
                        } catch(IOException ignored){}
                    }
                }
                if("https".equals(u.getScheme())&&"br-wispy-grass-bijdsp0n-toplive8.compute.c-5.ap-southeast-1.aws.neon.tech".equals(u.getHost())
                    &&(u.getPort()==-1||u.getPort()==443)&&("/".equals(u.getPath())||"/health".equals(u.getPath())))return null;
                if("https".equals(u.getScheme())&&"ep-old-shape-bic5gm1z.neonauth.c-5.ap-southeast-1.aws.neon.tech".equals(u.getHost())&&(u.getPort()==-1||u.getPort()==443)&&u.getPath()!=null&&(u.getPath().equals("/neondb/auth")||u.getPath().startsWith("/neondb/auth/")))return null;
                return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback callback){
                runOnUiThread(()->{
                    if(!trusted(Uri.parse(origin))||geoCallback!=null){callback.invoke(origin,false,false);return;}
                    if(checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED){callback.invoke(origin,true,false);return;}
                    geoOrigin=origin;geoCallback=callback;requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION},LOCATION_CODE);
                });
            }
            @Override public void onGeolocationPermissionsHidePrompt(){runOnUiThread(()->{geoCallback=null;geoOrigin=null;});}
            @Override public void onPermissionRequest(PermissionRequest req){
                runOnUiThread(()->{
                    if(!trusted(req.getOrigin())||pending!=null){req.deny();return;}
                    ArrayList<String> needed=new ArrayList<>();
                    for(String r:req.getResources()){
                        String p;
                        if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r))p=Manifest.permission.CAMERA;
                        else if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r))p=Manifest.permission.RECORD_AUDIO;
                        else {req.deny();return;}
                        if(checkSelfPermission(p)!=PackageManager.PERMISSION_GRANTED&&!needed.contains(p))needed.add(p);
                    }
                    if(needed.isEmpty()){req.grant(req.getResources());return;}
                    pending=req;requestPermissions(needed.toArray(new String[0]),MEDIA_CODE);
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest req){ runOnUiThread(()->{if(pending==req)pending=null;}); }
        });
        web.loadUrl(ORIGIN+"/index.html");
    }
    private boolean trusted(Uri u){return u!=null&&"https".equals(u.getScheme())&&"toplive.local".equals(u.getHost())&&(u.getPort()==-1||u.getPort()==443);}
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] res){
        super.onRequestPermissionsResult(code,p,res);
        if(code==LOCATION_CODE&&geoCallback!=null){GeolocationPermissions.Callback cb=geoCallback;String o=geoOrigin;geoCallback=null;geoOrigin=null;cb.invoke(o,res.length>0&&res[0]==PackageManager.PERMISSION_GRANTED,false);return;}
        if(code==MEDIA_CODE&&pending!=null){
            PermissionRequest req=pending;pending=null;
            boolean ok=res.length>0;for(int x:res)ok&=x==PackageManager.PERMISSION_GRANTED;
            if(ok)req.grant(req.getResources());else req.deny();
        }
    }
    @Override protected void onStop(){
        super.onStop();
        if(web!=null)web.evaluateJavascript("window.onBackground && window.onBackground()",null);
    }
    @Override protected void onStart(){
        super.onStart();if(web!=null)web.evaluateJavascript("window.onForeground && window.onForeground()",null);
    }
    @Override protected void onDestroy(){
        if(web!=null){web.destroy();web=null;}
        super.onDestroy();
    }
}
