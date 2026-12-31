# frozen_string_literal: true

require 'json'
require 'uri'

# Keep static aliases out of the weather and advertising Functions.
module PagesRoutes
  MISREAD_PDFS = File.readlines(File.expand_path('../data/legacy-pdf-encoding-paths.txt', __dir__), chomp: true).freeze
  RETIRED_ASSETS = File.readlines(File.expand_path('../data/legacy-browser-assets.txt', __dir__), chomp: true).freeze
  # The incomplete filename does not identify a particular PDF or design.
  # Show the matching collection, never pick an arbitrary download.
  PARTIAL_PATHS = {
    '/downloads/metiniai/2028/2028-met' => '/2028/#metiniai-sablonai',
    '/downloads/metiniai/2028/nemokamas-2028-met' => '/2028/#metiniai-sablonai',
    '/downloads/m' => '/pdf-kalendoriai/'
  }.freeze

  def self.write(output:, includes:)
    raise 'Cloudflare route limit exceeded' if includes.length > 100

    output.join('_routes.json').write(JSON.generate(version: 1, include: includes, exclude: []) + "\n")
    headers = output.join('_headers')
    if headers.file? && !headers.read.include?("/weather-card-data/*\n")
      # Only this internal binary container is excluded. The public PNG
      # endpoints and their HTML pages remain directly indexable.
      text = headers.read + "/weather-card-data/*\n  X-Robots-Tag: noindex\n  Cache-Control: public, max-age=0, must-revalidate\n"
      raise 'Cloudflare Pages header rule limit exceeded' if text.lines.count { |line| line.start_with?('/') } > 100

      headers.write(text)
    end
    file = output.join('_redirects')
    return unless file.file?

    rules = file.readlines(chomp: true)
    by_source = rules.to_h { |line| [line.split.first, line] }
    additions = []
    register = lambda do |source, target|
      rule = "#{source} #{target} 301"
      raise 'Cloudflare Pages redirect line too long' if rule.bytesize > 1000
      next if source == target || by_source[source] == rule
      raise "Conflicting redirect: #{source}" if by_source.key?(source)
      raise "Chained redirect: #{target}" if by_source.key?(target)

      by_source[source] = rule
      additions << rule
    end
    MISREAD_PDFS.each do |pdf|
      [pdf, pdf.sub(/\.pdf\z/, '.webp')].each do |legacy|
        next unless by_source.key?(legacy)

        target = by_source.fetch(legacy).split.fetch(1)
        unless target.start_with?('/downloads/') && target.end_with?(File.extname(legacy))
          raise 'Invalid calendar destination'
        end

        original = URI::DEFAULT_PARSER.unescape(target)
        misread = original.b.force_encoding('Windows-1252').encode('UTF-8')
        source = URI::DEFAULT_PARSER.escape(misread, /[^A-Za-z0-9\-._~\/]/)
        register.call(source, target)
      end
    end
    RETIRED_ASSETS.each do |source|
      match = %r{\A/assets/releases/[0-9a-f]{20}/((?:[a-z0-9-]+/)*[a-z0-9-]+\.(?:js|json)|fonts/Lato-(?:Regular|Bold)-latin-lt\.woff2)\z}.match(source)
      raise "Invalid historical asset: #{source}" unless match
      next if output.join(source.delete_prefix('/')).file?

      target = "assets/#{match[1]}"
      register.call(source, "/#{target}") if output.join(target).file?
    end
    # Retired public print index. Never expose the internal QA manifest.
    if output.join('assets/data/print-catalog.json').file? && !output.join('assets/data/manifest.json').exist?
      register.call('/assets/data/manifest.json', '/assets/data/print-catalog.json')
    end
    # Old crawler bookmarks for the two independent sitemap files.
    register.call('/sitemaps/main.xml', '/sitemap.xml') if output.join('sitemap.xml').file?
    register.call('/orai/sitemap.xml', '/sitemap-orai.xml') if output.join('sitemap-orai.xml').file?
    PARTIAL_PATHS.each do |source, target|
      register.call(source, target) if output.join(target.split('#').first.delete_prefix('/'), 'index.html').file?
    end
    return if additions.empty?
    raise 'Cloudflare Pages static redirect limit exceeded' if rules.length + additions.length > 2000

    file.write((rules + additions).join("\n") + "\n")
  end
end
