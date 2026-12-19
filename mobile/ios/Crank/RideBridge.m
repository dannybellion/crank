#import <React/RCTBridgeModule.h>
@interface RCT_EXTERN_MODULE(Ride, NSObject)
RCT_EXTERN_METHOD(call:(NSString *)operation data:(NSString *)data resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
@end
