# frozen_string_literal: true

require 'json'
require 'uri'

# Finalize the two routing files after the site has generated its download links.
# Encoding aliases are static and should never be sent to Pages Functions.
module PagesRoutes
  # Use the short legacy keys so every alias follows the verified PDF mapping.
  MISREAD_PDFS = File.readlines(File.expand_path('../data/legacy-pdf-encoding-paths.txt', __dir__), chomp: true).freeze

  def self.write(output:, includes:)
    raise 'Cloudflare route limit exceeded' if includes.length > 100

    output.join('_routes.json').write(JSON.generate(version: 1, include: includes, exclude: []) + "\n")
    file = output.join('_redirects')
    return unless file.file?

    rules = file.readlines(chomp: true)
    by_source = rules.to_h { |line| [line.split.first, line] }
    additions = MISREAD_PDFS.filter_map do |legacy|
      # Recover only observed misreadings, using the existing PDF as the target.
      next unless by_source.key?(legacy)

      target = by_source.fetch(legacy).split.fetch(1)
      raise 'Invalid calendar PDF destination' unless target.start_with?('/downloads/') && target.end_with?('.pdf')

      original = URI::DEFAULT_PARSER.unescape(target)
      misread = original.b.force_encoding('Windows-1252').encode('UTF-8')
      source = URI::DEFAULT_PARSER.escape(misread, /[^A-Za-z0-9\-._~\/]/)
      rule = "#{source} #{target} 301"
      raise 'Cloudflare Pages redirect line too long' if rule.bytesize > 1000
      next if source == target || by_source[source] == rule
      raise "Conflicting PDF redirect: #{source}" if by_source.key?(source)

      by_source[source] = rule
      rule
    end
    return if additions.empty?
    raise 'Cloudflare Pages static redirect limit exceeded' if rules.length + additions.length > 2000

    file.write((rules + additions).join("\n") + "\n")
  end
end
