# Publication template only. Replace the placeholder with the published zip's
# verified SHA-256, after resolving the Icons8 redistribution permission.
cask "pdf-preview-ai" do
  version "0.0.2"
  digest = "REPLACE_WITH_VERIFIED_RELEASE_SHA256"
  raise "Supply the actual release checksum before installing this template" unless digest.match?(/\A[0-9a-f]{64}\z/) && digest != "0" * 64

  sha256 digest

  url "https://github.com/mhiqrambg/pdf-preview-ai/releases/download/v#{version}/PDF-Preview-ai.zip"
  name "PDF Preview"
  desc "PDF reader with an OpenAI-compatible assistant"
  homepage "https://github.com/mhiqrambg/pdf-preview-ai"

  depends_on macos: :sequoia

  app "PDF Preview.app"

  caveats "Unsigned and not notarized. Updates require a new download."
end
