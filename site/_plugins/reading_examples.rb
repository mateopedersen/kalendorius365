# frozen_string_literal: true

require_relative '../../lib/reading_examples'

module Jekyll
  class ReadingExamplesGenerator < Generator
    def generate(site)
      pages = site.pages.to_h { |page| [page.url.sub(/index\.html\z/, ''), page] }
      ReadingExamples.load.each do |route, example|
        example[:links].each do |url|
          next unless url.start_with?('/')
          destination = url.split(/[?#]/, 2).first
          raise "Missing target #{url} for #{route}" unless pages.key?(destination)
        end
        pages.fetch(route).data['reading_example'] = example.fetch(:html)
      end
    end
  end
end
