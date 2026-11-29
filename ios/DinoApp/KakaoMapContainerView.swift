import KakaoMapsSDK
import UIKit
import os

/// 작업 위치 지도 (#67). 카카오맵 SDK v2(KakaoMapsSDK)로 좌표를 가운데에 둔 지도와 마커를 그린다.
/// Fabric 컴포넌트 RCTKakaoMapView(ObjC++)가 감싸 쓴다 (JS 스펙 src/shared/native/KakaoMapViewNativeComponent.ts).
///
/// - 움직이지 않는 표시용이라 제스처를 모두 끄고 터치도 받지 않는다 (스크롤·누르기는 RN 쪽이 받는다)
/// - SDK 초기화는 처음 지도를 그릴 때 한다 (콜드 스타트에 넣지 않는다). 앱 키는 카카오 로그인과 같은 Info.plist KAKAO_APP_KEY
/// - 생명주기는 자동이 아니다 (KakaoMapsSDK 주의사항): 창에 붙거나 앱이 활성일 때만 엔진을 켜고, 내려가면 resetEngine 으로 정리한다
/// - SDK(2.12.19)는 인증 응답 전부터 바탕·마커·로고를 그린다. 응답이 200 이면 성공, 201(서버 5xx)·202(네트워크
///   3회 실패)도 '통과'로 보고 authenticationSucceeded 를 부른다. 그 밖(4xx)이면 그리기를 멈추고 authenticationFailed.
///   준비 알림은 지도 뷰가 붙고 인증 결과가 성공으로 온 뒤에만 보낸다 (#223). 그 전엔 JS 가 회색 자리로 덮어 둔다.
///   201·202 는 토큰 없이 통과한 것이라 이 조건으로도 타일 없는 지도를 막지 못한다 — 기기 로그로 가린다
///   (SDK 자체 로그 'Authentication Passed..[코드]'·'Passed2', 이 파일의 KakaoMap 로그)
/// - 축척은 정수 줌 레벨이 아니라 '1pt 당 m'로 받는다 (#240). 지도 크기 × 축척만큼의 범위를 SDK 영역 맞추기
///   (CameraUpdate.make(area:))로 보인다. 크기를 바꾸면 SDK 가 레벨을 다시 계산하므로(줌 16 이 수십 m 폭으로 보였다.
///   SDK 헤더 KakaoMap.keepLevelOnResize: viewRect 크기가 변하면 레벨별 카메라 높이를 다시 계산하고, 기본값 false 라
///   레벨을 지키도록 카메라를 고치지 않는다) 크기를 맞춘 다음에 맞추고, 이동이 끝나면 실제 축척을 KakaoMap 로그로 남긴다
///
/// ObjC 헤더(DinoApp-Swift.h)에 SDK 타입이 드러나지 않게, 공개 면은 기본 타입과 블록만 쓴다.
@objc public final class KakaoMapContainerView: UIView {
  /// 지도와 마커를 다 그렸고 카카오 인증 결과가 성공(200·201·202)으로 왔다 (#223). 201·202 면 타일이 없을 수 있다
  @objc public var onReady: (() -> Void)?
  /// 지도를 그리지 못했다. 카카오 인증 오류 코드(401 등), 앱 키 없음 -2, 그 밖 -1
  @objc public var onError: ((Int) -> Void)?

  private let engine = KakaoMapEngine()

  override public init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    engine.attach(to: self)
  }

  @available(*, unavailable)
  public required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  /// 가운데 좌표와 축척(1pt 당 m). 처음이면 지도를 준비하고, 이미 그렸으면 범위를 다시 맞추고 마커를 옮긴다
  @objc public func setCenter(latitude: Double, longitude: Double, metersPerPoint: Double) {
    engine.setCenter(latitude: latitude, longitude: longitude, metersPerPoint: metersPerPoint)
  }

  /// 뷰가 내려간다. 엔진을 멈추고 자원을 놓는다 (상세를 들락날락해도 메모리가 쌓이지 않게)
  @objc public func destroy() {
    engine.destroy()
  }

  override public func didMoveToWindow() {
    super.didMoveToWindow()
    engine.windowDidChange(attached: window != nil)
  }

  fileprivate func emitReady() {
    onReady?()
  }

  fileprivate func emitError(_ code: Int) {
    onError?(code)
  }
}

/// SDK 엔진과 이벤트 delegate. 공개 클래스와 떼어 두어 생성 헤더에 SDK 프로토콜이 나오지 않게 한다
private final class KakaoMapEngine: NSObject, MapControllerDelegate, KakaoMapEventDelegate {
  private static let viewName = "mapview"
  private static let poiStyleID = "work-location-marker"
  private static let layerID = "work-location"
  /// Figma 마커(반투명 원 52 + 핀 48)에서 핀 끝 y 45.5 / 52. 핀 끝이 좌표를 가리킨다
  private static let markerAnchor = CGPoint(x: 0.5, y: 45.5 / 52)
  /// 앱 키가 없어 SDK 를 켜지 않았다
  private static let noAppKeyError = -2
  private static let unknownError = -1
  /// 영역을 맞추기 전 첫 카메라 레벨. 맞추기 전 화면은 JS 회색 자리가 덮으므로 어림값이면 된다
  private static let initialLevel = 15
  /// 위도 1도의 길이(m, 구면 근사). 범위가 수백 m 라 이 근사로 충분하다
  private static let metersPerDegree = 111_195.0
  private static var sdkInitialized = false
  /// Release 빌드에서도 Console.app(기기 로그)으로 인증 결과를 볼 수 있게 남긴다 (#223)
  private static let log = Logger(
    subsystem: Bundle.main.bundleIdentifier ?? "DinoApp", category: "KakaoMap")

  private weak var host: KakaoMapContainerView?
  private let container = KMViewContainer()
  private var controller: KMController?
  private var center: MapPoint?
  /// 화면 1pt 에 담길 실제 거리(m). JS 가 Figma 축척을 넘긴다 (#240)
  private var metersPerPoint = 0.0
  private var poi: Poi?
  private var attached = false
  private var appActive = UIApplication.shared.applicationState == .active
  private var observing = false
  private var failed = false
  private var destroyed = false
  /// 지도 뷰를 붙이고 마커까지 찍었다
  private var viewAdded = false
  /// 인증 성공 콜백이 왔다 (200·201·202. KakaoMapsSDK 는 지도마다 인증을 요청하고 결과를 그 지도의 delegate 로 알린다)
  private var authenticated = false
  private var readySent = false

  func attach(to host: KakaoMapContainerView) {
    self.host = host
    container.frame = host.bounds
    container.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    container.isUserInteractionEnabled = false
    host.addSubview(container)
  }

  func setCenter(latitude: Double, longitude: Double, metersPerPoint: Double) {
    guard !destroyed else { return }
    let point = MapPoint(longitude: longitude, latitude: latitude)
    center = point
    self.metersPerPoint = metersPerPoint
    if let map = kakaoMap {
      fitCamera(map)
      poi?.position = point
      return
    }
    prepareIfNeeded()
  }

  func windowDidChange(attached: Bool) {
    self.attached = attached
    if attached {
      prepareIfNeeded()
    }
    updateRendering()
  }

  func destroy() {
    guard !destroyed else { return }
    destroyed = true
    stopObserving()
    poi = nil
    kakaoMap?.eventDelegate = nil
    if let controller {
      controller.pauseEngine()
      controller.resetEngine()
      controller.delegate = nil
    }
    controller = nil
  }

  private var kakaoMap: KakaoMap? {
    controller?.getView(Self.viewName) as? KakaoMap
  }

  /// 좌표가 있고 창에 붙었을 때 한 번 SDK 를 켜고 엔진을 준비한다 (인증은 엔진이 알아서 한다)
  private func prepareIfNeeded() {
    guard !destroyed, !failed, controller == nil, center != nil, attached else { return }
    guard Self.initializeSdk() else {
      failed = true
      host?.emitError(Self.noAppKeyError)
      return
    }
    let controller = KMController(viewContainer: container)
    controller.delegate = self
    self.controller = controller
    startObserving()
    guard controller.prepareEngine() else {
      // 엔진을 준비하지 못했다. 불러오는 중으로 남지 않게 실패로 알린다
      fail(Self.unknownError)
      return
    }
    updateRendering()
  }

  /// 창에 붙어 있고 앱이 활성일 때만 그린다. 백그라운드·화면을 떠나면 렌더링을 멈춘다
  private func updateRendering() {
    guard let controller, !destroyed else { return }
    if attached && appActive {
      if !controller.isEngineActive {
        controller.activateEngine()
      }
    } else if controller.isEngineActive {
      controller.pauseEngine()
    }
  }

  private static func initializeSdk() -> Bool {
    if sdkInitialized {
      return true
    }
    // Info.plist KAKAO_APP_KEY = $(KAKAO_NATIVE_APP_KEY). Secrets.xcconfig 없이 만든 빌드는 빈 값이다
    let appKey =
      (Bundle.main.object(forInfoDictionaryKey: "KAKAO_APP_KEY") as? String)?
      .trimmingCharacters(in: .whitespaces) ?? ""
    guard !appKey.isEmpty else { return false }
    SDKInitializer.InitSDK(appKey: appKey)
    sdkInitialized = true
    return true
  }

  // MARK: 앱 활성 상태

  private func startObserving() {
    guard !observing else { return }
    observing = true
    let center = NotificationCenter.default
    center.addObserver(
      self, selector: #selector(willResignActive),
      name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(
      self, selector: #selector(didBecomeActive),
      name: UIApplication.didBecomeActiveNotification, object: nil)
  }

  private func stopObserving() {
    guard observing else { return }
    observing = false
    NotificationCenter.default.removeObserver(self)
  }

  @objc private func willResignActive() {
    appActive = false
    updateRendering()
  }

  @objc private func didBecomeActive() {
    appActive = true
    updateRendering()
  }

  // MARK: MapControllerDelegate

  func addViews() {
    guard let center else { return }
    controller?.addView(
      MapviewInfo(
        viewName: Self.viewName, viewInfoName: "map", defaultPosition: center,
        defaultLevel: Self.initialLevel))
  }

  func addViewSucceeded(_ viewName: String, viewInfoName: String) {
    guard let map = kakaoMap, let center else { return }
    // 크기 변경을 마친 알림(kakaoMapDidResized)을 받아 축척을 다시 맞춘다 (#240)
    map.eventDelegate = self
    // 레이아웃이 addView 보다 먼저 끝나면 크기 변경을 받지 못하므로 여기서 다시 맞춘다 (KakaoMapsSDK View Controls)
    map.viewRect = container.bounds
    // 크기를 맞추면 SDK 가 레벨을 다시 계산하므로, 그 뒤에 축척대로 범위를 맞춘다 (#240)
    fitCamera(map)
    // 표시용: 이동·확대·축소·회전·기울이기 제스처를 모두 끈다
    let gestures: [GestureType] = [
      .doubleTapZoomIn, .twoFingerTapZoomOut, .pan, .rotate, .zoom, .tilt, .longTapAndDrag,
      .rotateZoom, .oneFingerZoom,
    ]
    for gesture in gestures {
      map.setGestureEnable(type: gesture, enable: false)
    }
    addMarker(on: map, at: center)
    viewAdded = true
    emitReadyIfDone()
  }

  func addViewFailed(_ viewName: String, viewInfoName: String) {
    fail(Self.unknownError)
  }

  func containerDidResized(_ size: CGSize) {
    guard let map = kakaoMap else { return }
    map.viewRect = CGRect(origin: .zero, size: size)
    fitCamera(map)
  }

  func authenticationSucceeded() {
    // SDK 는 코드를 넘기지 않는다. 200 인지 201·202(통과)인지는 SDK 자체 로그로 본다.
    // notice 로 남겨 Console.app 기본 설정(정보 메시지 제외)에서도 보이게 한다
    Self.log.notice("카카오맵 인증 성공 콜백 (200·201·202 — SDK 로그 'Authentication OK'·'Passed' 로 구분)")
    authenticated = true
    emitReadyIfDone()
  }

  func authenticationFailed(_ errorCode: Int, desc: String) {
    // 200·201·202 가 아닌 응답(400·401·403·429 등). SDK 는 이때 그리기를 멈춘다.
    // 키·번들 ID 미등록, 카카오맵 사용 설정 꺼짐, 쿼터 초과 등. 다시 시도하지 않고 회색 자리로 둔다 (무한 재시도 금지.
    // 네트워크 오류는 SDK 가 세 번 다시 시도한 뒤 202 로 통과시켜 여기로 오지 않는다)
    Self.log.error(
      "카카오맵 인증 실패 code=\(errorCode, privacy: .public) desc=\(desc, privacy: .public)")
    fail(errorCode)
  }

  // MARK: KakaoMapEventDelegate

  /// SDK 가 지도 크기 변경(과 그에 따른 레벨 재계산)을 마쳤다. 그 위에 축척대로 다시 맞춘다 (#240)
  func kakaoMapDidResized(_ kakaoMap: KakaoMap) {
    guard !destroyed else { return }
    fitCamera(kakaoMap)
  }

  // MARK: 축척 (#240)

  /// 지도 크기(pt) × 축척만큼의 범위가 화면에 가득 차게 카메라를 옮긴다. 크기를 맞춘 다음에 부른다
  private func fitCamera(_ map: KakaoMap) {
    guard let center, metersPerPoint > 0 else { return }
    let size = map.viewRect.size
    guard size.width > 0, size.height > 0 else { return }
    let area = Self.area(
      around: center.wgsCoord,
      width: Double(size.width) * metersPerPoint,
      height: Double(size.height) * metersPerPoint)
    map.moveCamera(CameraUpdate.make(area: area)) { [weak self, weak map] in
      DispatchQueue.main.async {
        guard let engine = self, let map, !engine.destroyed else { return }
        engine.logScale(of: map)
      }
    }
  }

  /// 실제로 보이는 축척을 기기 로그로 남긴다. Release 빌드에서도 Console.app·log collect 로 Figma 축척과 대조한다
  private func logScale(of map: KakaoMap) {
    let rect = map.viewRect
    guard rect.width > 0, rect.height > 0 else { return }
    // 가장자리는 범위 밖으로 칠 수 있어 가운데 줄의 1/4–3/4 지점(폭의 절반)으로 잰다
    let left = map.getPosition(CGPoint(x: rect.width / 4, y: rect.height / 2)).wgsCoord
    let right = map.getPosition(CGPoint(x: rect.width * 3 / 4, y: rect.height / 2)).wgsCoord
    let span = Double(rect.width) / 2
    let meters = Self.distance(left, right)
    let target = metersPerPoint
    let level = map.zoomLevel
    Self.log.notice(
      "작업 위치 지도 축척 \(meters / span, format: .fixed(precision: 3), privacy: .public) m/pt (\(span, format: .fixed(precision: 0), privacy: .public)pt 에 \(meters, format: .fixed(precision: 0), privacy: .public)m, 목표 \(target, format: .fixed(precision: 3), privacy: .public) m/pt, 레벨 \(level, privacy: .public))"
    )
  }

  /// 가운데에서 동서 width·남북 height(m) 범위
  private static func area(around center: GeoCoordinate, width: Double, height: Double)
    -> AreaRect
  {
    let dLat = height / 2 / metersPerDegree
    let dLng = width / 2 / (metersPerDegree * cos(center.latitude * .pi / 180))
    return AreaRect(
      southWest: MapPoint(longitude: center.longitude - dLng, latitude: center.latitude - dLat),
      northEast: MapPoint(longitude: center.longitude + dLng, latitude: center.latitude + dLat))
  }

  /// 두 지점 사이 거리(m, 하버사인)
  private static func distance(_ a: GeoCoordinate, _ b: GeoCoordinate) -> Double {
    let radius = metersPerDegree * 180 / .pi
    let dLat = (b.latitude - a.latitude) * .pi / 180
    let dLng = (b.longitude - a.longitude) * .pi / 180
    let h =
      sin(dLat / 2) * sin(dLat / 2)
      + cos(a.latitude * .pi / 180) * cos(b.latitude * .pi / 180) * sin(dLng / 2) * sin(dLng / 2)
    return 2 * radius * asin(min(1, sqrt(h)))
  }

  /// 지도 뷰가 붙고 인증 성공 콜백이 왔으며 실패·해제 전일 때 한 번만 알린다 (#223)
  private func emitReadyIfDone() {
    guard viewAdded, authenticated, !failed, !destroyed, !readySent else { return }
    readySent = true
    host?.emitReady()
  }

  private func fail(_ code: Int) {
    guard !failed, !destroyed else { return }
    failed = true
    host?.emitError(code)
  }

  private func addMarker(on map: KakaoMap, at point: MapPoint) {
    // KakaoMapsSDK 는 그림을 (화면 배율 / 2) 로 키워 그린다. 마커 그림은 52pt 를 2배(104px) 한 배율 하나짜리다
    guard let image = UIImage(named: "KakaoMapMarker") else { return }
    let manager = map.getLabelManager()
    let style = PoiStyle(
      styleID: Self.poiStyleID,
      styles: [
        PerLevelPoiStyle(
          iconStyle: PoiIconStyle(symbol: image, anchorPoint: Self.markerAnchor), level: 0)
      ])
    manager.addPoiStyle(style)
    let layer = manager.addLabelLayer(
      option: LabelLayerOptions(
        layerID: Self.layerID, competitionType: .none, competitionUnit: .poi, orderType: .rank,
        zOrder: 0))
    poi = layer?.addPoi(option: PoiOptions(styleID: Self.poiStyleID), at: point)
    poi?.show()
  }
}
