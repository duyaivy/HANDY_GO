import ExpoModulesCore
import Foundation

public final class BookingDraftFilesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BookingDraftFiles")

    Function("prepareDirectory") {
      let manager = FileManager.default
      var directory = try manager.url(
        for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true
      ).appendingPathComponent("booking-drafts", isDirectory: true)
      try manager.createDirectory(at: directory, withIntermediateDirectories: true)
      try manager.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
                                ofItemAtPath: directory.path)
      var resources = URLResourceValues()
      resources.isExcludedFromBackup = true
      try directory.setResourceValues(resources)
    }
  }
}
