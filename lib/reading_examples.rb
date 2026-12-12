# frozen_string_literal: true

require 'cgi'
require 'date'
require 'uri'

# One editor-written question and its answer per canonical URL. Each article
# chooses where it belongs; there is no fallback question or generated copy.
module ReadingExamples
  ROOT = File.expand_path('../data/editorial', __dir__)
  HREF = /\[([^\[\]]+)\]\(([^()\s]+)\)/
  module_function

  def sources
    known = {}
    %w[references.psv reading-sources.psv].each do |catalog|
      File.foreach(File.join(ROOT, catalog), chomp: true) do |line|
        key, url, label = line.split('|', 3)
        raise "Invalid reading reference #{key}" if known.key?(key) || label.to_s.empty? || !URI.parse(url).is_a?(URI::HTTPS)
        known[key] = url
      end
    end
    known
  end

  def paragraph(text, refs, route, destinations)
    content = CGI.escapeHTML(text).gsub(HREF) do
      label, key = Regexp.last_match.captures
      key = CGI.unescapeHTML(key)
      if key.start_with?('@')
        url = refs.fetch(key.delete_prefix('@'))
      else
        url = key
        raise "Invalid link #{key} on #{route}" unless key.match?(%r{\A/(?:[a-z0-9-]+/)*(?:[?#][a-zA-Z0-9&=._%#-]+)?\z})
        Date.iso8601(key.split('=').last) if key.start_with?('/mano-diena/?data=')
        raise "Self-link on #{route}" if key == route
      end
      destinations << url
      %(<a href="#{CGI.escapeHTML(url)}">#{label}</a>)
    end
    raise "Malformed reading on #{route}" if content.match?(/[\[\]]/)
    "<p>#{content}</p>"
  end

  def load
    refs = sources
    rows = {}
    titles = {}
    texts = {}
    Dir[File.join(ROOT, 'readings/*.psv')].sort.each do |file|
      File.foreach(file, chomp: true).with_index(1) do |raw, i|
        next if raw.empty? || raw.start_with?('#')
        url, question, *answer = raw.split('|', -1)
        raise "Invalid route in #{file}:#{i}" unless url.match?(%r{\A/(?:[a-z0-9-]+/)*\z})
        if rows.key?(url) || question.to_s.empty? || titles.key?(question) || answer.empty? || answer.any?(&:empty?)
          raise "Missing or repeated example in #{file}:#{i} #{url}"
        end
        titles[question] = url
        links = []
        body = answer.map do |copy|
          raise "Same paragraph at #{texts[copy]} and #{url}" if texts.key?(copy)
          texts[copy] = url
          paragraph(copy, refs, url, links)
        end
        raise "Missing internal link in #{file}:#{i}" unless links.any? { |href| href.start_with?('/') }
        raise "Repeated link in #{file}:#{i}" unless links == links.uniq
        html = %(<div class="reading-example"><h3>#{CGI.escapeHTML(question)}</h3>#{body.join}</div>)
        rows[url] = { html: html, links: links }
      end
    end
    rows
  end
end
