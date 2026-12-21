# frozen_string_literal: true

require 'digest'
require 'fileutils'
require 'json'
require 'uri'

# A revision is a directory, rather than a query parameter: it remains a distinct
# cache key even if a zone cache rule ignores query strings. Keep the last two
# releases so a tab opened before deployment can still lazy-load its modules.
module AssetRelease
  extend self
  RETAIN_RELEASES = 3
  # Keep the client code for a few more open tabs without duplicating the
  # 1,200+ individually loaded share records in each historical snapshot.
  # A Pages build can have its own fingerprint between daily Git builds.
  # Reserve room for the in-between Pages build as well as the next daily
  # rotation. The absolute Pages limit and file headroom take priority.
  RETAIN_RUNTIMES = RETAIN_RELEASES + 2
  RUNTIME_FILE_BUDGET = 1_075
  RELEASE_MANIFEST = 'assets/release-manifest.json'

  # These two old entry points are still requested. Keep their original
  # bytes and the complete relative import chain, outside the rolling window.
  # Sources: bc21ebeb (lunar) and 8b04ada2 (shell).
  ARCHIVED_MODULES = %w[
    df2f6c56de91b8e2e31d/lunar/lunar-loader.js
    df2f6c56de91b8e2e31d/lunar/lunar.js
    df2f6c56de91b8e2e31d/lunar/lunar-engine.js
    df2f6c56de91b8e2e31d/lunar/astronomy-engine.js
    a205ee4b81b9e5bee79e/shell/site-shell.js
  ].freeze

  def copy_archived_modules(source, destination)
    ARCHIVED_MODULES.each do |name|
      input = File.join(source, name)
      next unless File.file?(input)

      output = File.join(destination, name)
      if File.exist?(output)
        raise "Conflicting immutable module: #{name}" unless FileUtils.compare_file(input, output)
        next
      end
      FileUtils.mkdir_p(File.dirname(output))
      FileUtils.cp(input, output)
    end
  end

  def fingerprint_paths(public_dir)
    Dir.glob(File.join(public_dir, 'assets/**/*')).select do |path|
      # The share loader revalidates each record at its stable URL. Cloning
      # the entire growing daily archive into each bundle exhausts Pages.
      File.file?(path) && !path.include?('/assets/releases/') &&
        !path.start_with?(File.join(public_dir, 'assets/sharing/records/')) &&
        path.delete_prefix(public_dir + '/') != RELEASE_MANIFEST &&
        path.end_with?('.js', '.css', '.woff2', '.ttf', '.json')
    end.sort
  end

  def revision_for(public_dir, paths)
    digest = Digest::SHA256.new
    paths.each do |path|
      digest << path.delete_prefix(public_dir + '/') << "\0" << File.binread(path) << "\0"
    end
    digest.hexdigest[0, 20]
  end

  def previous_revisions(public_dir, key = 'retained_revisions')
    path = File.join(public_dir, RELEASE_MANIFEST)
    return [] unless File.file?(path)
    limit = key == 'runtime_revisions' ? RETAIN_RUNTIMES : RETAIN_RELEASES
    Array(JSON.parse(File.read(path))[key]).grep(/\A[0-9a-f]{20}\z/).uniq.first(limit)
  rescue JSON::ParserError
    []
  end

  # Stage all retained releases until the new fingerprint is known. A rebuild
  # may produce the same current revision; discarding one here would lose an
  # older release on every unchanged build. publish applies the final limit.
  def stash_previous_releases(public_dir, stash_dir, previous)
    copy_archived_modules(File.join(public_dir, 'assets/releases'), File.join(stash_dir, 'archived'))
    Array(previous).grep(/\A[0-9a-f]{20}\z/).uniq.first(RETAIN_RUNTIMES).each do |revision|
      source = File.join(public_dir, 'assets', 'releases', revision)
      FileUtils.cp_r(source, File.join(stash_dir, revision)) if File.directory?(source)
    end
  end

  def restore_previous_releases(public_dir, stash_dir, previous)
    restored = []
    Array(previous).grep(/\A[0-9a-f]{20}\z/).first(RETAIN_RELEASES).each do |revision|
      source = File.join(stash_dir, revision)
      next unless File.directory?(source)
      unless complete_module_tree?(source, public_dir)
        warn "Skipping incomplete retained asset release #{revision}"
        next
      end

      destination = File.join(public_dir, 'assets', 'releases', revision)
      FileUtils.rm_rf(destination)
      FileUtils.mkdir_p(File.dirname(destination))
      FileUtils.cp_r(source, destination)
      restored << revision
    end
    restored
  end

  # A release can age out while a browser is still loading its fonts and
  # deferred modules. Never substitute today's code at an immutable old URL.
  # The share loader calls /assets/sharing/records/ directly, so the unreferenced
  # record copies are the only files omitted from these extra runtime trees.
  def keep_older_runtimes(public_dir, stash_dir, history, manifest)
    copy_archived_modules(File.join(stash_dir, 'archived'), File.join(public_dir, 'assets/releases'))
    active = manifest.fetch('retained_revisions')
    archived = []
    # The full release has priority as the site grows. Reserve space for
    # sitemaps, headers and other files written after this step.
    published = Dir.glob(File.join(public_dir, '**/*')).count { |path| File.file?(path) }
    remaining = [RUNTIME_FILE_BUDGET, 20_000 - 200 - published].min
    candidates = Array(history).grep(/\A[0-9a-f]{20}\z/).uniq - active
    candidates.each do |revision|
      break if archived.length >= RETAIN_RUNTIMES || remaining <= 0
      source = File.join(stash_dir, revision)
      next unless File.directory?(source) && complete_module_tree?(source, public_dir)

      files = Dir.glob('**/*', base: source).select do |file|
        File.file?(File.join(source, file)) && !file.start_with?('sharing/records/')
      end
      next if files.empty? || files.length > remaining
      next if files.any? { |file| File.symlink?(File.join(source, file)) }

      # Skip whole snapshots if a future client starts referencing records
      # through a versioned path. Partial module graphs are not safe to serve.
      next if files.grep(/\.(js|css|json)\z/).any? do |file|
        File.binread(File.join(source, file)).include?("/assets/releases/#{revision}/sharing/records/")
      end

      dest = File.join(public_dir, 'assets/releases', revision)
      files.each do |file|
        FileUtils.mkdir_p(File.dirname(File.join(dest, file)))
        FileUtils.cp(File.join(source, file), File.join(dest, file))
      end
      remaining -= files.size
      archived << revision
    end
    manifest['runtime_revisions'] = archived
    File.write(File.join(public_dir, RELEASE_MANIFEST), JSON.pretty_generate(manifest) + "\n")
  end

  # A retained immutable release is useful only when its module graph is whole.
  # Older partial builds can contain editor entry points whose relative imports
  # were never copied; do not publish those broken trees as supported releases.
  def complete_module_tree?(tree_dir, public_dir)
    Dir.glob(File.join(tree_dir, '**/*.js')).all? do |path|
      content = File.read(path)
      next false if content.match?(/^(?:<<<<<<<|=======|>>>>>>>)(?: |$)/)

      content.scan(/\b(?:from\s*|import\s*(?:\(\s*)?)["']([^"']+\.js(?:\?[^"']*)?)["']/).flatten.all? do |specifier|
        clean = specifier.split('?', 2).first
        target = if clean.start_with?('/')
          own_prefix = "/assets/releases/#{File.basename(tree_dir)}/"
          clean.start_with?(own_prefix) ? File.join(tree_dir, clean.delete_prefix(own_prefix)) : File.join(public_dir, clean.delete_prefix('/'))
        elsif clean.start_with?('./', '../')
          File.expand_path(clean, File.dirname(path))
        else
          next true
        end
        File.file?(target)
      end
    end
  end

  def rewrite_references(content, urls)
    # Only known, generated files are changed. Download URLs, routes, API paths,
    # fragment IDs, unknown strings and user-generated data remain untouched.
    content.gsub(%r{/assets/(?!releases/)[^\s"'<>`\)]+}) do |reference|
      bare, fragment = reference.split('#', 2)
      bare = bare.split('?', 2).first
      replacement = urls[bare]
      replacement ? replacement + (fragment ? "##{fragment}" : '') : reference
    end
  end

  # Encode only the local PDF path after matching the on-disk UTF-8 filename
  # and computing its version. Some crawlers otherwise read ė as Ä—.
  # Keep download filenames, visible text, existing escapes and queries intact.
  def encode_pdf_links(html)
    return html unless html.include?('/downloads/')

    html.gsub(%r{(\shref=["'])(/downloads/[^"'<>\s?#]+\.pdf)(?=["'?#])}) do |match|
      prefix, path = Regexp.last_match.captures
      next match if path.ascii_only?

      prefix + URI::DEFAULT_PARSER.escape(path, /[^\x00-\x7f]/)
    end
  end

  def publish(public_dir, previous: [])
    public_dir = File.expand_path(public_dir)
    paths = fingerprint_paths(public_dir)
    revision = revision_for(public_dir, paths)
    prefix = "/assets/releases/#{revision}"
    urls = paths.to_h do |path|
      original = '/' + path.delete_prefix(public_dir + '/')
      [original, prefix + original.delete_prefix('/assets')]
    end
    records = {}
    paths.each do |path|
      original = '/' + path.delete_prefix(public_dir + '/')
      destination = File.join(public_dir, urls.fetch(original))
      content = File.binread(path)
      if path.end_with?('.js', '.css')
        content = rewrite_references(content, urls)
        # Relative module specifiers keep the mirrored assets tree. The source
        # Jekyll query revision is unnecessary inside a revision directory.
        content = content.gsub(/((?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["'])([^"']+\.js)(?:\?[^"']*)?(["'])/) do
          pre, specifier, quote = Regexp.last_match.values_at(1, 2, 3)
          "#{pre}#{specifier}#{quote}"
        end
      end
      FileUtils.mkdir_p(File.dirname(destination))
      File.binwrite(destination, content)
      records[original] = {'url' => urls.fetch(original), 'sha256' => Digest::SHA256.hexdigest(content)}
    end
    # This is a public dataset download, not a runtime dependency. Keep its
    # stable, revalidating URL so crawled links outlive the retained JS graphs.
    html_urls = urls.reject { |original, _| original == '/assets/data/namedays/cc-by-sa-4.0.json' }
    Dir.glob(File.join(public_dir, '**/*.html')).each do |path|
      html = rewrite_references(File.read(path), html_urls)
      File.write(path, encode_pdf_links(html))
    end
    # Compatibility endpoints are mutable and revalidate. Give their module
    # imports the same immutable destination as the current HTML.
    paths.select { |path| path.end_with?('.js', '.css') }.each do |path|
      content = rewrite_references(File.read(path), urls)
      if path.end_with?('.js')
        original = '/' + path.delete_prefix(public_dir + '/')
        content = content.gsub(/((?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["'])([^"']+\.js)(?:\?[^"']*)?(["'])/) do
          pre, specifier, quote = Regexp.last_match.values_at(1, 2, 3)
          absolute = specifier.start_with?('.') ? File.expand_path(specifier, File.dirname(original)) : specifier
          target = urls[absolute]
          target ? "#{pre}#{target}#{quote}" : Regexp.last_match(0)
        end
      end
      File.write(path, content)
    end
    retained = ([revision] + previous).uniq.take(RETAIN_RELEASES)
    Dir.glob(File.join(public_dir, 'assets/releases/*')).each do |directory|
      FileUtils.rm_rf(directory) unless retained.include?(File.basename(directory))
    end
    manifest = {'revision' => revision, 'retained_revisions' => retained, 'assets' => records}
    File.write(File.join(public_dir, RELEASE_MANIFEST), JSON.pretty_generate(manifest) + "\n")
    manifest
  end
end
