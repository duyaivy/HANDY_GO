Pod::Spec.new do |s|
  s.name = 'BookingDraftFiles'
  s.version = '1.0.0'
  s.summary = 'Protects local booking drafts.'
  s.homepage = 'https://github.com/duyaivy/HANDY_GO'
  s.license = 'MIT'
  s.author = 'HandyGo'
  s.source = { :git => 'https://github.com/duyaivy/HANDY_GO.git' }
  s.platforms = { :ios => '15.1' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
