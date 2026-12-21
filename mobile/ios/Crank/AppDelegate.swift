import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider

@main
class AppDelegate: UIResponder, UIApplicationDelegate, RNAppAuthAuthorizationFlowManager {
  weak var authorizationFlowManagerDelegate: RNAppAuthAuthorizationFlowManagerDelegate?

  func application(_ app: UIApplication, open url: URL,
                   options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
    return authorizationFlowManagerDelegate?.resumeExternalUserAgentFlow(with: url) ?? false
  }

  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    window = UIWindow(frame: UIScreen.main.bounds)

    factory.startReactNative(
      withModuleName: "Crank",
      in: window,
      launchOptions: launchOptions
    )

    return true
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}

import CoreBluetooth
import AudioToolbox

@objc(Ride)
final class Ride: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  @objc static func requiresMainQueueSetup() -> Bool { true }
  typealias Object = [String:Any]
  lazy var central = CBCentralManager(delegate:self,queue:.main)
  var devices = [String:CBPeripheral]()
  var trainer:CBPeripheral?, strap:CBPeripheral?, control:CBCharacteristic?
  var timer: Timer?
  var active = false, paused = false, sim = false, ready = false, scanning = false
  var meta = Object(), steps = [Object](), trace = [Int](), heartTrace = [Int](), edits = [Object]()
  var power=0, hr=0, rpm=0, watts=0, percent=100, index=0, at=0, lap=0, elapsed=0, previous = -1, sent=0, pending = -1
  var start=0.0, next=0.0, last=0.0, requested=0.0
  var notice=""
  let folder = FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
  var file:URL { folder.appendingPathComponent("active.json") }
  var samples:URL { folder.appendingPathComponent("samples.txt") }
  var history:FileHandle?
  var now:Double { ProcessInfo.processInfo.systemUptime }
  var duration:Int { steps[index]["seconds"] as! Int }
  func encode(_ v:Any)throws->Data { try JSONSerialization.data(withJSONObject:v) }
  @objc(call:data:resolve:reject:)
  func call(_ operation:String,data:String,resolve:@escaping RCTPromiseResolveBlock,reject:@escaping RCTPromiseRejectBlock){
    DispatchQueue.main.async { [self] in
      do {
        var value:Any = Object()
        switch operation {
        case "scan":
          scanning=true
          if central.state == .poweredOn { scan() }
          else if [.unauthorized,.poweredOff,.unsupported].contains(central.state) {reject("ble","Enable Bluetooth and allow access",nil);return}
        case "devices":
          value=devices.map { ["id":$0.key,"name":$0.value.name ?? "Bluetooth device"] }
        case "selectDevice":
          guard active, !sim, let change=try JSONSerialization.jsonObject(with:Data(data.utf8)) as? [String:String],
                let role=change["role"], ["trainer","strap"].contains(role), let id=change["id"] else {
            reject("ble","No Bluetooth ride in progress",nil);return
          }
          let replacement=device(id)
          if !id.isEmpty && (replacement == nil || replacement == (role=="trainer" ? strap : trainer)) {
            reject("ble","Scan for your device again",nil);return
          }
          if role=="trainer" {
            paused=true;watts=0;power=0;rpm=0;next=0
            send([8,1])
            if let p=trainer {p.delegate=nil;central.cancelPeripheralConnection(p)}
            trainer=replacement;control=nil;ready=false;pending = -1;previous = -1
            notice=id.isEmpty ? "Select a trainer in Bluetooth" : "Connecting to trainer…"
          } else {
            if let p=strap {p.delegate=nil;central.cancelPeripheralConnection(p)}
            strap=replacement;hr=0
          }
          meta[role]=id;meta[role+"Name"]=change["name"]
          if let p=replacement {p.delegate=self;central.connect(p)}
        case "start":
          if active || FileManager.default.fileExists(atPath:file.path) {reject("busy","Ride already open",nil);return}
          meta=try JSONSerialization.jsonObject(with:Data(data.utf8)) as! Object
          steps=meta["steps"] as! [Object]; sim=meta["sim"] as! Bool
          if !sim && central.state != .poweredOn && central.state != .unknown {reject("ble","Enable Bluetooth",nil);return}
          try encode(meta).write(to:file,options:.atomic)
          try Data().write(to:samples)
          history=try FileHandle(forWritingTo:samples)
          trace=[];heartTrace=[];hr=0;power=0;rpm=0;edits=[];start=0;next=0;percent=100;index=0;at=0;elapsed=0;lap=0;previous = -1;pending = -1
          active=true;paused=false;ready=false;notice=sim ? "" : "Connecting to trainer…"
          UIApplication.shared.isIdleTimerDisabled=true
          if !sim && central.state == .poweredOn { connect() }
          timer=Timer.scheduledTimer(withTimeInterval:0.2,repeats:true){[weak self] _ in self?.tick()}
        case "state":
          if active {
            let query = try JSONSerialization.jsonObject(with: Data(data.utf8)) as? Object
            let offset = max(0, query?["traceFrom"] as? Int ?? 0)
            value=["active":true,"steps":steps,"name":meta["name"]!,"ftp":meta["ftp"]!,"sim":sim,"power":power,"rpm":rpm,"hr":hr,"target":watts,"elapsed":elapsed,"at":at,"index":index,"percent":percent,"edits":edits,"trace":Array(trace.dropFirst(offset)),"heartTrace":Array(heartTrace.dropFirst(offset)),"trainerReady":sim || ready,"strapReady":strap?.state == .connected && hr > 0,"paused":paused,"notice":notice] as Object
          } else if FileManager.default.fileExists(atPath:file.path) {value=["done":true]}
        case "result":
          var r=try JSONSerialization.jsonObject(with:Data(contentsOf:file)) as! Object
          r["samples"]=try String(contentsOf:samples,encoding:.utf8).split(separator:"\n").compactMap{try? JSONSerialization.jsonObject(with:Data($0.utf8))}
          value=r
        case "clear":
          if !active {try? FileManager.default.removeItem(at:file);try? FileManager.default.removeItem(at:samples)}
        default:
          if active {
            if operation == "skip" || (operation == "repeat" && at > 0) {
              edits.append(["index":index, "seconds":at, "restart":operation == "repeat"])
            }
            switch operation {
            case "pause":paused.toggle();next=0;if !paused {notice=""}
            case "skip":index+=1;lap+=1;at=0
            case "repeat":at=0;lap+=1
            case "extend":steps[index]["seconds"]=duration+60
            case "plus":percent=min(150,percent+1)
            case "minus":percent=max(50,percent-1)
            case "finish":finish()
            default:break
            }
            if index>=steps.count {finish()} else {tick()}
          }
        }
        resolve(String(decoding:try encode(value),as:UTF8.self))
      } catch {reject("ride",error.localizedDescription,error)}
    }
  }
  func scan(){
    central.scanForPeripherals(withServices:[CBUUID(string:"1826"),CBUUID(string:"180D")])
    DispatchQueue.main.asyncAfter(deadline:.now()+12){self.central.stopScan();self.scanning=false}
  }
  func centralManagerDidUpdateState(_ c:CBCentralManager){
    if c.state == .poweredOn {if scanning {scan()};if active && !sim {connect()}}
    else if active && !sim {ready=false;paused=true;notice="Bluetooth unavailable"}
  }
  func centralManager(_ c:CBCentralManager,didDiscover p:CBPeripheral,advertisementData:[String:Any],rssi:NSNumber){
    devices[p.identifier.uuidString]=p
  }
  func device(_ id:String)->CBPeripheral? {
    guard let u=UUID(uuidString:id) else{return nil}
    return devices[id] ?? central.retrievePeripherals(withIdentifiers:[u]).first
  }
  func connect(){
    trainer=device(meta["trainer"] as? String ?? "")
    strap=device(meta["strap"] as? String ?? "")
    if trainer==nil {notice="Scan for your trainer again"}
    for p in [trainer,strap].compactMap({$0}) {p.delegate=self;central.connect(p)}
  }
  func centralManager(_ c:CBCentralManager,didConnect p:CBPeripheral){
    guard active && (p==trainer || p==strap) else {c.cancelPeripheralConnection(p);return}
    p.discoverServices([CBUUID(string:p==trainer ? "1826":"180D")])
  }
  func centralManager(_ c:CBCentralManager,didDisconnectPeripheral p:CBPeripheral,error:Error?){
    guard active && !sim && (p==trainer || p==strap) else{return}
    if p==trainer {ready=false;paused=true;control=nil;pending = -1;previous = -1;notice="Disconnected · reconnecting"}
    else {hr=0}
    if c.state == .poweredOn {c.connect(p)}
  }
  func peripheral(_ p:CBPeripheral,didDiscoverServices error:Error?){
    for s in p.services ?? [] {p.discoverCharacteristics(nil,for:s)}
  }
  func peripheral(_ p:CBPeripheral,didDiscoverCharacteristicsFor service:CBService,error:Error?){
    for c in service.characteristics ?? [] {
      if ["2AD2","2AD9","2A37"].contains(c.uuid.uuidString){p.setNotifyValue(true,for:c)}
    }
  }
  func peripheral(_ p:CBPeripheral,didUpdateNotificationStateFor c:CBCharacteristic,error:Error?){
    if p==trainer && c.uuid.uuidString=="2AD9" && c.isNotifying {control=c;send([0])}
  }
  func send(_ bytes:[UInt8]){
    guard let c=control else{return}
    pending=Int(bytes[0]);requested=now;sent=watts
    trainer?.writeValue(Data(bytes),for:c,type:.withResponse)
  }
  func peripheral(_ p:CBPeripheral,didUpdateValueFor c:CBCharacteristic,error:Error?){
    guard active, p==trainer || p==strap, let d=c.value,d.count>=2 else{return}
    func word(_ i:Int)->Int {i+1<d.count ? Int(d[i])+256*Int(d[i+1]):0}
    switch c.uuid.uuidString {
    case "2A37":hr=d[0]&1==1 ? word(1):Int(d[1])
    case "2AD2":
      let flags=word(0)
      var i=flags&1==0 ? 4:2
      if flags&2 != 0 {i+=2}
      if flags&4 != 0 {rpm=word(i)/2;i+=2}
      if flags&8 != 0 {i+=2}
      if flags&16 != 0 {i+=3}
      if flags&32 != 0 {i+=2}
      if flags&64 != 0 {power=max(0,Int(Int16(truncatingIfNeeded:word(i))));last=now}
    case "2AD9":
      guard d.count>=3,d[0]==128,Int(d[1])==pending else{return}
      pending = -1
      if d[2] != 1 && d[1] != 7 {notice="Trainer rejected ERG · check other apps";paused=true;ready=false;return}
      if d[1]==0 {send([7])}
      else if d[1]==7 {last=now;ready=true;notice=paused ? "Reconnected · resume when ready":""}
      else {previous=sent}
    default:break
    }
    tick()
  }
  func tick(){
    guard active else{return}
    if !sim && ((ready && now-last>10)||(pending>=0 && now-requested>6)){
      ready=false;paused=true;pending = -1
      if let p=trainer {central.cancelPeripheralConnection(p)}
    }
    guard ready || sim else{return}
    let due = !paused && now>=next
    if due && at>=duration {index+=1;lap+=1;at=0;if index>=steps.count {finish();return}}
    let s=steps[index]
    var pct=s["ftp"] as? Double ?? 0
    if let r=s["ramp"] as? [Double] {pct=r[0]+(r[1]-r[0])*Double(at)/Double(max(1,duration-1))}
    let base=s["watts"] as? Double ?? pct*(meta["ftp"] as! Double)/100
    watts=paused || s["free"] != nil ? 0:min(1500,Int((base*Double(percent)/100).rounded()))
    if !sim && previous != watts && pending<0 {send(watts==0 ? [4,0,0]:[5,UInt8(watts%256),UInt8(watts/256)])}
    guard due else{return}
    if sim {power=watts==0 ? 120:watts;rpm=89;hr=100+power/5}
    if start==0 {start=now;meta["started"]=Int(Date().timeIntervalSince1970*1000);try? encode(meta).write(to:file,options:.atomic)}
    if duration-at<=3 || at==0 {AudioServicesPlaySystemSound(1104)}
    let row=[Int((now-start).rounded()),power,rpm,hr,watts,lap]
    history?.write(Data(("\(row)\n").utf8))
    trace.append(power);heartTrace.append(hr)
    elapsed+=1;at+=1;next=now-next>1.2 ? now+1:next+1
  }
  func finish(){
    active=false;timer?.invalidate();history?.closeFile();UIApplication.shared.isIdleTimerDisabled=false
    if !sim {send([8,1]);for p in [trainer,strap].compactMap({$0}) {central.cancelPeripheralConnection(p)}}
    trainer=nil;strap=nil;control=nil
  }
}
