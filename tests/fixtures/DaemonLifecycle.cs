using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

var probe = new Probe();
var host = await Zongsoft.Plugins.Hosting.Application.DaemonAsync(args, builder =>
	builder.Services.AddHostedService(_ => probe));
var lifetime = host.Services.GetRequiredService<IHostApplicationLifetime>();
var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
var stopped = false;
lifetime.ApplicationStarted.Register(() => started.TrySetResult());
lifetime.ApplicationStopped.Register(() => stopped = true);

if(started.Task.IsCompleted || probe.Ready.IsCompleted)
	throw new InvalidOperationException("The host started during construction.");

using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
var running = host.RunAsync(timeout.Token);
await Task.WhenAll(started.Task, probe.Ready).WaitAsync(timeout.Token);
lifetime.StopApplication();
await running.WaitAsync(timeout.Token);
if(!stopped || !probe.Cancelled)
	throw new InvalidOperationException("The worker did not stop cleanly.");

Console.WriteLine("Constructed, started, cancelled and stopped");

sealed class Probe : BackgroundService
{
	private readonly TaskCompletionSource _ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
	public Task Ready => _ready.Task;
	public bool Cancelled { get; private set; }

	protected override async Task ExecuteAsync(CancellationToken stoppingToken)
	{
		_ready.SetResult();
		try
		{
			await Task.Delay(Timeout.Infinite, stoppingToken);
		}
		catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested)
		{
			this.Cancelled = true;
		}
	}
}
