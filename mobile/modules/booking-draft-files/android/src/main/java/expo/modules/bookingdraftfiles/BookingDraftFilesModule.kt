package expo.modules.bookingdraftfiles

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class BookingDraftFilesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BookingDraftFiles")

    Function("prepareDirectory") {
      val context = requireNotNull(appContext.reactContext)
      check(context.resources.getIdentifier("handygo_backup_rules", "xml", context.packageName) != 0)
      check(context.resources.getIdentifier("handygo_data_extraction_rules", "xml", context.packageName) != 0)
      val directory = File(context.filesDir, "booking-drafts")
      check(directory.isDirectory || directory.mkdir())
    }
  }
}
