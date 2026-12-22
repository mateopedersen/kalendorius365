# frozen_string_literal: true

# Keep tens of thousands of share images outside git. The normal Pages build
# validates file counts after Jekyll has written this release-local directory.
Jekyll::Hooks.register :site, :post_write do |site|
  next unless ENV['CF_PAGES'] == '1' || ENV['K365_BUILD_CARDS'] == '1'

  root = File.expand_path('../..', __dir__)
  system('node', 'scripts/weather/build-cards.mjs', File.expand_path(site.dest), chdir: root, exception: true)
end
