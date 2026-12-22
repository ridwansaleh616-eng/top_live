package id.toplive.app;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.webkit.JavascriptInterface;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

public class LanBridge {
    interface Sink {void event(JSONObject event);}
    private static final int DISCOVERY_PORT=39781, MAX_BYTES=180000, MAX_PEERS=4;
    private static final String PROTOCOL="TOPLIVE-LAN-05";
    private final Context ctx; private final Sink sink;
    private final ExecutorService io=Executors.newCachedThreadPool();
    private final ScheduledExecutorService clock=Executors.newSingleThreadScheduledExecutor();
    private final ConcurrentMap<String,Peer> peers=new ConcurrentHashMap<>();
    private volatile ServerSocket server;
    private volatile DatagramSocket discovery;
    private volatile WifiManager.MulticastLock multicast;
    private volatile JSONObject room;
    private final String deviceId;
    private volatile boolean dead=false;
    private final java.util.concurrent.atomic.AtomicInteger connectionEpoch=new java.util.concurrent.atomic.AtomicInteger();
    public LanBridge(Context c,Sink s){
        ctx=c.getApplicationContext();sink=s;
        String stored=ctx.getSharedPreferences("top-live",0).getString("id",null);
        if(stored==null){stored=UUID.randomUUID().toString();ctx.getSharedPreferences("top-live",0).edit().putString("id",stored).apply();}
        deviceId=stored;clock.scheduleWithFixedDelay(this::announce,0,2,TimeUnit.SECONDS);startDiscovery();
    }
    private JSONObject json(Object... kv){JSONObject o=new JSONObject();try{for(int i=0;i<kv.length;i+=2)o.put((String)kv[i],kv[i+1]);}catch(Exception ignored){}return o;}
    private void emit(Object... kv){if(!dead)sink.event(json(kv));}
    @JavascriptInterface public String identity(){return deviceId;}
    @JavascriptInterface public synchronized void startDiscovery(){
        if(dead||discovery!=null)return;
        try{
            WifiManager wm=(WifiManager)ctx.getSystemService(Context.WIFI_SERVICE);
            if(wm!=null){multicast=wm.createMulticastLock("toplive-discovery");multicast.setReferenceCounted(false);multicast.acquire();}
            DatagramSocket d=new DatagramSocket(null);d.setReuseAddress(true);d.bind(new InetSocketAddress(DISCOVERY_PORT));d.setBroadcast(true);discovery=d;
            io.execute(()->{byte[] b=new byte[2048];while(!d.isClosed()){
                try{
                    DatagramPacket p=new DatagramPacket(b,b.length);d.receive(p);
                    JSONObject msg=new JSONObject(new String(p.getData(),0,p.getLength(),StandardCharsets.UTF_8));
                    if(PROTOCOL.equals(msg.optString("protocol"))&&!deviceId.equals(msg.optString("device"))){
                        int port=msg.optInt("port");String id=msg.optString("id");
                        if(port>0&&port<=65535&&!id.isEmpty()){
                            emit("type","room","room",json("id",id,"name",msg.optString("name","Host"),"rate",msg.optInt("rate",1000),"address",p.getAddress().getHostAddress(),"port",port));
                        }
                    }
                }catch(Exception e){if(d.isClosed())break;}
            }});
        }catch(Exception e){releaseLock();emit("type","error","message","Penemuan Wi-Fi tidak tersedia. Gunakan alamat manual.");}
    }
    private void announce(){
        JSONObject info=room;if(info==null||dead)return;
        try(DatagramSocket d=new DatagramSocket()){
            d.setBroadcast(true);byte[] bytes=info.toString().getBytes(StandardCharsets.UTF_8);
            HashSet<InetAddress> destinations=new HashSet<>();
            destinations.add(InetAddress.getByName("255.255.255.255"));
            Enumeration<NetworkInterface> n=NetworkInterface.getNetworkInterfaces();
            while(n.hasMoreElements()){NetworkInterface ni=n.nextElement();if(!ni.isUp()||ni.isLoopback())continue;
                for(InterfaceAddress a:ni.getInterfaceAddresses())if(a.getBroadcast()!=null)destinations.add(a.getBroadcast());
            }
            for(InetAddress target:destinations)try{d.send(new DatagramPacket(bytes,bytes.length,target,DISCOVERY_PORT));}catch(IOException ignored){}
        }catch(Exception ignored){}
    }
    private String addresses(int port){
        ArrayList<String> list=new ArrayList<>();
        try{Enumeration<NetworkInterface> n=NetworkInterface.getNetworkInterfaces();while(n.hasMoreElements()){
            NetworkInterface ni=n.nextElement();if(!ni.isUp()||ni.isLoopback())continue;
            Enumeration<InetAddress> a=ni.getInetAddresses();while(a.hasMoreElements()){InetAddress ip=a.nextElement();
                if(ip instanceof Inet4Address&&ip.isSiteLocalAddress())list.add(ip.getHostAddress()+":"+port);
            }
        }}catch(Exception ignored){}
        return String.join(" / ",list);
    }
    @JavascriptInterface public synchronized void host(String name,int rate){
        stopRoom();if(dead)return;
        try{
            ServerSocket s=new ServerSocket();s.setReuseAddress(true);s.bind(new InetSocketAddress(0));server=s;
            String session=UUID.randomUUID().toString();
            room=json("protocol",PROTOCOL,"device",deviceId,"id",session,"name",name.substring(0,Math.min(name.length(),45)),"rate",Math.max(100,Math.min(rate,100000)),"port",s.getLocalPort());
            emit("type","hostReady","id",session,"address",addresses(s.getLocalPort()));
            io.execute(this::announce);
            io.execute(()->{while(!s.isClosed()){
                try{Socket sock=s.accept();if(peers.size()>=MAX_PEERS){sock.close();continue;}open(sock,true);}
                catch(Exception e){if(s.isClosed())break;}
            }});
        }catch(Exception e){emit("type","error","message","Room gagal dibuat: "+e.getMessage());stopRoom();}
    }
    @JavascriptInterface public void connect(String address,int port){
        disconnect();final int attempt=connectionEpoch.get();io.execute(()->{
            try{
                if(port<1||port>65535||!address.matches("[0-9.]{7,15}"))throw new IOException("Alamat IPv4 tidak valid");
                InetAddress ip=InetAddress.getByName(address);
                if(!ip.isSiteLocalAddress())throw new IOException("Gunakan IP privat Wi-Fi/hotspot");
                Socket sock=new Socket();sock.connect(new InetSocketAddress(ip,port),5000);
                if(dead||attempt!=connectionEpoch.get()){sock.close();return;}
                open(sock,false);
            }catch(Exception e){emit("type","error","message","Gagal terhubung ke host. Pastikan jaringan sama. "+e.getMessage());}
        });
    }
    private void open(Socket sock,boolean incoming)throws IOException{
        sock.setTcpNoDelay(true);sock.setKeepAlive(true);sock.setSoTimeout(30000);
        String id=incoming?UUID.randomUUID().toString():"host";
        Peer peer=new Peer(id,sock);Peer old=peers.put(id,peer);if(old!=null)old.close();
        emit("type","connected","peer",id,"incoming",incoming);
        io.execute(()->{
            try{
                while(!sock.isClosed()){
                    int len=peer.in.readInt();if(len<=0||len>MAX_BYTES)throw new IOException("Invalid packet");
                    byte[] bytes=new byte[len];peer.in.readFully(bytes);
                    JSONObject msg=new JSONObject(new String(bytes,StandardCharsets.UTF_8));
                    emit("type","signal","peer",id,"data",msg);
                }
            }catch(Exception ignored){}finally{
                if(peers.remove(id,peer))emit("type","disconnected","peer",id);
                peer.close();
            }
        });
    }
    @JavascriptInterface public void send(String peer,String raw){
        Peer p=peers.get(peer);if(p==null)return;byte[] data=raw.getBytes(StandardCharsets.UTF_8);if(data.length>MAX_BYTES||data.length==0)return;
        try{p.send(data);}catch(Exception e){p.close();}
    }
    @JavascriptInterface public void kick(String id){Peer p=peers.remove(id);if(p!=null){p.close();emit("type","disconnected","peer",id);}}
    @JavascriptInterface public void disconnect(){connectionEpoch.incrementAndGet();kick("host");}
    @JavascriptInterface public synchronized void stopRoom(){room=null;ServerSocket s=server;server=null;if(s!=null)try{s.close();}catch(IOException ignored){}for(String id:new ArrayList<>(peers.keySet()))if(!"host".equals(id))kick(id);}
    private synchronized void releaseLock(){if(multicast!=null){try{if(multicast.isHeld())multicast.release();}catch(Exception ignored){}multicast=null;}}
    public synchronized void stopAll(){stopRoom();disconnect();DatagramSocket d=discovery;discovery=null;if(d!=null)d.close();releaseLock();}
    public synchronized void shutdown(){dead=true;stopAll();clock.shutdownNow();io.shutdownNow();}
    private static class Peer {
        final String id;final Socket socket;final DataInputStream in;final DataOutputStream out;
        Peer(String i,Socket s)throws IOException{id=i;socket=s;in=new DataInputStream(new BufferedInputStream(s.getInputStream()));out=new DataOutputStream(new BufferedOutputStream(s.getOutputStream()));}
        synchronized void send(byte[] b)throws IOException{out.writeInt(b.length);out.write(b);out.flush();}
        void close(){try{socket.close();}catch(IOException ignored){}}
    }
}
